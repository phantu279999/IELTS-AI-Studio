"""Estimates based on provider-reported LLM tokens, never a provider invoice."""
from collections import defaultdict
from datetime import timezone,timedelta,datetime,time
from fastapi import HTTPException
from pydantic import BaseModel,Field
from sqlalchemy import select
from app.models.entities import ScoringRun,WritingNote,ExamSession,utc_now

KEY="llm-budget-v1"
VN=timezone(timedelta(hours=7))


class Budget(BaseModel):
    input:float=Field(default=0,ge=0,le=10000)
    cached:float=Field(default=0,ge=0,le=10000)
    output:float=Field(default=0,ge=0,le=10000)
    daily:float=Field(default=0,ge=0,le=100000)
    per_user:float=Field(default=0,ge=0,le=100000)


async def rates(db):
    row=await db.get(WritingNote,KEY)
    return Budget.model_validate(row.content if row else {})


def cost(b,u):
    inp=u.get("prompt_token_count",0) or 0
    cache=min(inp,u.get("cached_token_count",0) or 0)
    out=u.get("candidates_token_count",0) or 0
    return ((inp-cache)*b.input+cache*b.cached+out*b.output)/1000000


async def report(db,b):
    since=datetime.combine(utc_now().astimezone(VN).date(),time.min,VN).astimezone(timezone.utc)
    rows=defaultdict(lambda:dict(input=0,cached=0,output=0,calls=0,usd=0,failed=0))
    def add(uid,kind,model,u,failed=False):
        r=rows[uid or "shared",kind,u.get("actual_model_version") or model or "unknown"]
        r["input"]+=u.get("prompt_token_count") or 0
        r["cached"]+=u.get("cached_token_count") or 0
        r["output"]+=u.get("candidates_token_count") or 0
        r["calls"]+=u.get("call_count") or 0
        r["usd"]+=cost(b,u)
        r["failed"]+=int(failed)
    for uid,skill,model,status,evidence in await db.execute(select(
            ExamSession.user_id,ExamSession.skill,ScoringRun.model_version,ScoringRun.status,ScoringRun.evidence_json
        ).join(ExamSession,ExamSession.id==ScoringRun.session_id).where(ScoringRun.created_at>=since)):
        ev=evidence or {}
        if not ev.get("simulation") and not model.startswith("mock"):
            add(uid,skill,model,ev.get("token_usage") or {},status in ("FAILED","NEEDS_RETRY"))
    for uid,kind,c in await db.execute(select(WritingNote.owner_id,WritingNote.kind,WritingNote.content).where(
            WritingNote.updated_at>=since,WritingNote.kind.in_(["rewrite","sample","upgrade","coach","import","evaluation","lexical","translation","classgrade"]))):
        if c.get("usage") and not c.get("simulation"):
            add(uid or c.get("payer"),kind,c.get("model"),c["usage"])
    return [dict(user=k[0],kind=k[1],model=k[2],**v) for k,v in rows.items()]


async def check(db,uid):
    b=await rates(db)
    if not b.daily and not b.per_user:
        return
    rows=await report(db,b)
    if (b.daily and sum(r["usd"] for r in rows)>=b.daily) or (b.per_user and sum(r["usd"] for r in rows if r["user"]==uid)>=b.per_user):
        raise HTTPException(429,"Đã đạt hạn mức AI ước tính hôm nay. Có thể tiếp tục luyện thủ công.")
