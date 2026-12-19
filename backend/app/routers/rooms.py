from datetime import datetime
from secrets import token_hex
from fastapi import APIRouter,HTTPException
from pydantic import BaseModel,Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from app.models.entities import ExamTest,ExamSession,User,WritingNote,ScoringRun,utc_now
from app.routers.study import AUTH,DB,put,digest
from app.routers.sessions import new_exam
from app.schemas.sessions import CreateSessionRequest
from app.workers.deadlines import utc

router=APIRouter(prefix="/rooms",tags=["rooms"])


class Room(BaseModel):
    title:str=Field(min_length=1,max_length=100)
    tests:list[str]=Field(min_length=1,max_length=4)
    start:datetime|None=None


def available():
    return select(ExamTest).where(ExamTest.status=="published",ExamTest.visibility=="public",
                                  ExamTest.skill.in_(["reading","listening","writing","speaking"]))


@router.get("")
async def catalog(user:User=AUTH,db:AsyncSession=DB):
    tests=await db.scalars(available().order_by(ExamTest.title))
    recent=await db.scalars(select(WritingNote).where(WritingNote.owner_id==user.id,
        WritingNote.kind.in_(["room","seat"])).order_by(WritingNote.updated_at.desc()).limit(30))
    return dict(tests=[dict(id=t.id,title=t.title,skill=t.skill,duration=t.duration_minutes) for t in tests],
                rooms={r.content["code"]:r.content["title"] for r in recent})


@router.post("")
async def create(data:Room,user:User=AUTH,db:AsyncSession=DB):
    tests=(await db.scalars(available().where(ExamTest.id.in_(data.tests)))).all()
    if len(set(t.skill for t in tests))!=len(data.tests):
        raise HTTPException(422,"Chọn tối đa một đề công khai mỗi kỹ năng.")
    code=token_hex(5).upper()
    return await put(db,user.id,"room",digest("room",code),dict(code=code,**data.model_dump(mode="json")))


@router.post("/{code}")
async def join(code:str,advance:bool=False,user:User=AUTH,db:AsyncSession=DB):
    code=code.strip().upper()
    room=await db.get(WritingNote,digest("room",code),with_for_update=True)
    if not room:
        raise HTTPException(404,"Không tìm thấy phòng.")
    data=room.content
    ready=not data["start"] or utc(datetime.fromisoformat(data["start"]))<=utc_now()
    key=digest("seat",code,user.id)
    row=await db.get(WritingNote,key)
    ids=list(row.content["ids"]) if row else []
    items=[]
    for i,tid in enumerate(data["tests"]):
        test=await db.scalar(available().where(ExamTest.id==tid))
        if not test:
            raise HTTPException(409,"Một đề đã ngừng chia sẻ.")
        session=await db.get(ExamSession,ids[i]) if i<len(ids) else None
        if i<len(ids) and (not session or session.user_id!=user.id):
            raise HTTPException(409,"Phiên cũ không còn tồn tại.")
        if advance and ready and not session:
            session=new_exam(db,test,user,CreateSessionRequest(test_id=tid))
            await db.flush()
            ids.append(session.id)
        if session and not session.is_locked:
            advance=False
        score=None
        if session and session.is_locked:
            run=await db.scalar(select(ScoringRun).where(ScoringRun.session_id==session.id,ScoringRun.status=="COMPLETED").order_by(ScoringRun.created_at.desc()).limit(1))
            if run and not run.model_version.startswith("mock") and not (run.evidence_json or {}).get("simulation"):
                score=run.band_score
        items.append(dict(title=test.title,skill=test.skill,duration=test.duration_minutes,
                          sid=session.id if session else None,done=bool(session and session.is_locked),score=score))
    await put(db,user.id,"seat",key,dict(ids=ids,code=code,title=data["title"]))
    return dict(**data,items=items,ready=ready)
