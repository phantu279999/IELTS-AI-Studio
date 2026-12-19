from typing import Literal
from statistics import mean
from uuid import uuid4
from fastapi import APIRouter,Depends,HTTPException
from pydantic import BaseModel,Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from app.auth.dependencies import require_admin
from app.engines.costs import KEY,Budget,rates,report,check
from app.engines.skills import revisions
from app.models.entities import User,WritingNote,utc_now
from app.routers.study import DB,put,score

router=APIRouter(prefix="/admin/evaluation",tags=["evaluation"],dependencies=[Depends(require_admin)])


class Sample(BaseModel):
    question:str=Field(min_length=5,max_length=4000)
    essay:str=Field(min_length=10,max_length=14000)
    teacher:float=Field(ge=0,le=9,multiple_of=.5)


class Trial(BaseModel):
    number:Literal[1,2]
    versions:list[str]=Field(min_length=1,max_length=2)
    samples:list[Sample]=Field(min_length=1,max_length=10)


@router.get("")
async def dashboard(db:AsyncSession=DB):
    b=await rates(db)
    trials=await db.scalars(select(WritingNote).where(WritingNote.kind=="trial").order_by(WritingNote.updated_at.desc()).limit(20))
    from app.production import settings, today
    from sqlalchemy import text
    quota = None
    if settings.production:
        used = await db.scalar(text("SELECT used FROM ai_calls WHERE day=:day"), {"day":today()})
        quota = {"used":used or 0, "limit":settings.ai_daily_calls}
    return dict(quota=quota,rates=b,rows=await report(db,b),history=[r.content for r in trials])


@router.put("")
async def configure(data:Budget,db:AsyncSession=DB):
    if (data.daily or data.per_user) and not (data.input and data.output):
        raise HTTPException(422,"Cần đơn giá đầu vào và đầu ra để bật hạn mức.")
    return await put(db,None,"rates",KEY,data.model_dump())


@router.post("")
async def evaluate(data:Trial,user:User=Depends(require_admin),db:AsyncSession=DB):
    known={v["version"]:v["text"] for v in await revisions(db,data.number)}
    if not set(data.versions)<=known.keys():
        raise HTTPException(422,"Phiên bản không tồn tại.")
    results=[]
    for version in dict.fromkeys(data.versions):
        rows=[]
        for sample in data.samples:
            await check(db,user.id)
            out=await score(db,data.number,sample.question,sample.essay,override=(known[version],version))
            band=out["result"]["task_band"]
            await put(db,user.id,"evaluation",uuid4().hex,{k:out[k] for k in ("usage","model","simulation")})
            rows.append(dict(band=band,teacher=sample.teacher,error=abs(band-sample.teacher),model=out["model"],simulation=out["simulation"]))
        sim=any(r["simulation"] for r in rows)
        results.append(dict(version=version,rows=rows,simulation=sim,
            mae=None if sim else round(mean(r["error"] for r in rows),3),
            within=None if sim else round(100*mean(r["error"]<=.5 for r in rows),1),
            above_one=None if sim else round(100*mean(r["error"]>1 for r in rows),1)))
    return await put(db,user.id,"trial",uuid4().hex,dict(date=utc_now().isoformat(),task=data.number,results=results))
