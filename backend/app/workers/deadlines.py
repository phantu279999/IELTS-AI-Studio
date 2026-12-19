"""The database deadline governs writes even when the scheduler is offline."""
import asyncio
import logging
from datetime import timezone
from fastapi import HTTPException, BackgroundTasks
from sqlalchemy import select
from app.database import AsyncSessionLocal
from app.models.entities import ExamSession,User,utc_now
from app.state_machine import ExamState


def utc(value):
    return value.replace(tzinfo=timezone.utc) if value and not value.tzinfo else value


def editable(session):
    if session.deadline and utc(session.deadline)<=utc_now():
        raise HTTPException(409,"Đã hết giờ. Hệ thống chỉ chấm bản đã lưu trước hạn.")


async def sweep(factory=AsyncSessionLocal):
    from app.routers.sessions import submit_session
    from app.routers.speaking import submit_speaking_session
    async with factory() as db:
        rows=(await db.execute(select(ExamSession.id,ExamSession.user_id,ExamSession.skill).where(
            ExamSession.status==ExamState.IN_PROGRESS.value, ExamSession.deadline<=utc_now(),
            ExamSession.user_id.is_not(None),ExamSession.is_locked.is_(False)
        ).order_by(ExamSession.deadline).limit(50))).all()
    async def finish(sid,uid,skill):
        async with factory() as db:
            try:
                user=await db.get(User,uid)
                if skill=="speaking":
                    await submit_speaking_session(sid,BackgroundTasks(),True,user,db)
                else:
                    await submit_session(sid,user,db)
            except HTTPException as exc:
                if exc.status_code!=409:
                    logging.warning("Timed submission %s status %s",sid,exc.status_code)
            except Exception:
                logging.exception("Timed submission failed %s",sid)
    for i in range(0,len(rows),4):
        await asyncio.gather(*(finish(*row) for row in rows[i:i+4]))


async def watch():
    while True:
        try:
            await sweep()
        except Exception:
            logging.exception("Deadline scan failed")
        await asyncio.sleep(5)
