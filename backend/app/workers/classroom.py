"""Submission rows are authoritative. Redis carries only job IDs and accelerates pickup."""
import asyncio
import base64
import logging
from datetime import timedelta
from uuid import uuid4
from fastapi import HTTPException
from sqlalchemy import select
from app.config import settings
from app.database import AsyncSessionLocal
from app.engines.answer_engine import QuestionRule,grade_objective_section
from app.engines.costs import check
from app.models.classroom import Assignment,Recipient,Submission,Classroom,Member,Notice,Job,Quota
from app.models.entities import User,utc_now,WritingNote
from app.redis_client import redis_client
from app.routers.study import score,today
from app.workers.deadlines import utc

QUEUE="learnen:grades:v1"
LOG=logging.getLogger(__name__)


def month():
    return str(today())[:7]


def notify(db,room,student,text):
    db.add(Notice(room=room,student=student,text=text))


async def wake(ids):
    if redis_client.is_available and ids:
        try:
            await redis_client._client.rpush(QUEUE,*ids)
        except Exception:
            LOG.warning("Classroom queue deferred to database")


async def finalize(db,a,r,s):
    if s.state!="working":
        raise HTTPException(409,"Lượt này đã nộp.")
    s.submitted=min(utc(s.until),utc_now())
    owner=(await db.get(Classroom,a.room)).owner
    if a.config["grading"]=="manual":
        s.state="review"
        notify(db,a.room,owner,"Cần chấm bài · "+a.title)
        return []
    s.state="queued"
    payer={"teacher":owner,"student":r.student,"platform":"platform"}[a.config["payer"]]
    job=Job(id=str(uuid4()),submission=s.id,payer=payer,period=month(),retry_at=utc_now())
    db.add(job)
    return [job.id]


def objective(data,answers):
    rules=[QuestionRule.model_validate(q) for q in data["questions"]]
    res=grade_objective_section(answers,rules,"listening" if data["skill"]=="listening" else "reading",data.get("format","academic"))
    details=[dict(number=d.question_number,correct=d.is_correct,category=q.question_type)
             for d,q in zip(res.details,rules)]
    return dict(band=res.band_score if data["skill"] in ("reading","listening") else round(9*res.raw_score/max(1,len(rules))*2)/2,details=details,
                correct=res.raw_score,total=len(rules),source="key",simulation=False,
                errors=[d["category"] for d in details if not d["correct"]])


async def evaluate(db,data,answers):
    if data.get("questions") and data["skill"]!="speaking":
        return objective(data,answers)
    if data["skill"]=="speaking":
        from app.routers.speaking import (_build_llm_provider,_build_stt_provider,_build_pronunciation_provider,
            SpeakingAnswerInput,SpeakingScoringPipeline,AudioQualityAnalyzer)
        inputs=[]
        for q in data["questions"]:
            clip=answers.get(q["question_id"])
            if clip:
                mime,payload=clip.split(",",1)
                inputs.append(SpeakingAnswerInput(answer_id=q["question_id"],question_id=q["question_id"],
                    part=q["part"],prompt_text=q["prompt"],audio_bytes=base64.b64decode(payload),
                    mime_type=mime.split(";")[0][5:]))
        if not inputs:
            return dict(source="empty",errors=["Chưa có bản ghi"],band=0)
        pipeline=SpeakingScoringPipeline(llm_provider=_build_llm_provider(),stt_provider=_build_stt_provider(),
            pronunciation_provider=_build_pronunciation_provider(),audio_analyzer=AudioQualityAnalyzer(),
            asr_confidence_threshold=settings.asr_confidence_threshold,rubric_version=settings.speaking_rubric_version,
            prompt_version=settings.speaking_prompt_version,thinking_budget=settings.gemini_thinking_budget_rubric)
        result=await pipeline.run(inputs)
        return dict(source="voice",band=result.overall_band,simulation=result.evidence.get("simulation"),
                    model=result.model_version,usage=result.evidence.get("token_usage"),errors=[],
                    criteria=[dict(name=c.criterion,band=c.band,summary=c.summary_vi) for c in result.criteria])
    text=answers.get("text","").strip()
    if not text:
        return dict(source="empty",errors=["Bài trống"],band=0)
    out=await score(db,data["task"],data["prompt"],text,data.get("fields"))
    task=out["result"]
    issues=[x for c in task["criteria"] for x in c["issues"] if text[x["start_offset"]:x["end_offset"]]==x["original"]]
    return dict(source="essay",simulation=out["simulation"],band=task["task_band"],issues=issues,
                model=out["model"],usage=out["usage"],errors=[x.get("category") or x["criterion"] for x in issues],
                criteria=[dict(name=c["criterion"],band=c["band"],summary=c["summary_vi"]) for c in task["criteria"]])


async def reserve(db,j):
    # Lock the payer before the first monthly quota row is created.
    if j.payer!="platform":
        await db.get(User,j.payer,with_for_update=True)
    q=await db.get(Quota,j.payer,with_for_update=True)
    if not q:
        if j.payer=="platform":
            return False
        q=Quota(payer=j.payer,period=month(),used=0,allowance=0)
        db.add(q)
    if q.period!=month():
        q.period=month()
        q.used=0
    if q.used>=q.allowance:
        return False
    q.used+=1
    j.period=q.period
    j.reserved=True
    return True


async def process(db,jid):
    j=await db.get(Job,jid,with_for_update=True)
    if not j or j.state not in ("queued","running") or utc(j.retry_at)>utc_now():
        return
    s=await db.get(Submission,j.submission,with_for_update=True)
    if s.state!="queued":
        j.state="cancelled"
        await db.commit()
        return
    r=await db.get(Recipient,s.recipient)
    a=await db.get(Assignment,r.assignment)
    room=await db.get(Classroom,a.room)
    paid=a.content["skill"] in ("writing","speaking") and any(v.strip() for v in s.answers.values()) and (
        settings.llm_provider!="mock" or (a.content["skill"]=="speaking" and settings.stt_provider!="mock" and
        any((settings.groq_api_key,settings.openai_api_key,getattr(settings,"deepgram_api_key",None)))))
    if paid and not j.reserved:
        try:
            await check(db,j.payer)
            allowed=await reserve(db,j)
        except HTTPException:
            allowed=False
        if not allowed:
            s.state="review"
            j.state="quota"
            s.result=dict(message="Chưa có hạn mức AI. Giáo viên có thể chấm tay hoặc chạy lại.")
            notify(db,a.room,room.owner,"Cần chấm tay do hạn mức · "+a.title)
            await db.commit()
            return
    j.state="running"
    j.tries+=1
    generation=j.tries
    j.retry_at=utc_now()+timedelta(minutes=10)
    await db.commit()
    try:
        result=await asyncio.wait_for(evaluate(db,a.content,s.answers),timeout=480)
        failed=False
    except Exception:
        LOG.warning("Unable to grade classroom job %s",jid)
        await db.rollback()
        failed=True
        result=dict(message="Không chấm tự động được. Chuyển giáo viên xem lại.")
    j=await db.get(Job,jid,with_for_update=True,populate_existing=True)
    if j.state!="running" or j.tries!=generation:
        return
    s=await db.get(Submission,j.submission,with_for_update=True,populate_existing=True)
    r=await db.get(Recipient,s.recipient)
    a=await db.get(Assignment,r.assignment)
    room=await db.get(Classroom,a.room)
    if failed and j.tries<3:
        j.state="queued"
        j.retry_at=utc_now()+timedelta(seconds=30*j.tries)
    else:
        j.state="failed" if failed else "done"
        if (failed or result.get("simulation")) and j.reserved:
            q=await db.get(Quota,j.payer,with_for_update=True)
            if q and q.period==j.period:
                q.used=max(0,q.used-1)
            j.reserved=False
        if result.get("usage"):
            db.add(WritingNote(key=uuid4().hex,owner_id=None if j.payer=="platform" else j.payer,
                kind="classgrade",content={k:result.get(k) for k in ("model","simulation","usage")}))
        s.result=result
        if a.config["grading"]=="auto" and result.get("band") is not None and not result.get("simulation"):
            s.state="returned"
            notify(db,a.room,r.student,"Đã có kết quả · "+a.title)
        else:
            s.state="review"
            notify(db,a.room,room.owner,"Chờ giáo viên duyệt · "+a.title)
    await db.commit()


async def maintain(db):
    now=utc_now()
    due=await db.scalars(select(Submission).where(Submission.state=="working",Submission.until<=now)
                         .with_for_update(skip_locked=True).limit(100))
    for s in due:
        r=await db.get(Recipient,s.recipient)
        a=await db.get(Assignment,r.assignment)
        await finalize(db,a,r,s)
    stmt=select(Recipient,Assignment).join(Assignment,Recipient.assignment==Assignment.id).join(
        Classroom,Classroom.id==Assignment.room).join(Member,(Member.room==Classroom.id)&(Member.student==Recipient.student)).where(
        Classroom.archived.is_(False),Member.state=="active",Recipient.reminded.is_(False),
        Assignment.opens<=now,Assignment.due>now,Assignment.due<=now+timedelta(hours=24)).limit(100).with_for_update(of=Recipient,skip_locked=True)
    for r,a in await db.execute(stmt):
        if not await db.scalar(select(Submission.id).where(Submission.recipient==r.id,Submission.submitted.is_not(None)).limit(1)):
            notify(db,a.room,r.student,"Sắp đến hạn · "+a.title)
        r.reminded=True
    await db.commit()


async def one(jid):
    async with AsyncSessionLocal() as db:
        await process(db,jid)


async def worker():
    while True:
        try:
            async with AsyncSessionLocal() as db:
                ids=list(await db.scalars(select(Job.id).where(Job.state.in_(["queued","running"]),
                    Job.retry_at<=utc_now()).order_by(Job.retry_at).limit(12)))
            if redis_client.is_available:
                try:
                    batch=await redis_client._client.lpop(QUEUE,4)
                    ids=list(dict.fromkeys((batch or [])+ids))
                except Exception:
                    pass
            if ids:
                await asyncio.gather(*(one(i) for i in ids[:4]))
        except Exception:
            LOG.exception("Classroom worker will retry")
        await asyncio.sleep(2)

async def deadlines():
    # This loop stays independent of provider latency.
    while True:
        try:
            async with AsyncSessionLocal() as db:
                await maintain(db)
        except Exception:
            LOG.exception("Class deadline scan failed")
        await asyncio.sleep(3)
