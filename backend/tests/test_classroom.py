import io
from contextlib import asynccontextmanager
from datetime import timedelta
import pytest
from openpyxl import load_workbook
from sqlalchemy import select
from conftest import register_user_headers
from app.database import get_db
from app.main import app
from app.models.entities import utc_now
from app.models.classroom import Job,Submission
from app.workers.classroom import maintain,process

pytestmark=pytest.mark.asyncio
P="/api/v1/classroom"
def connect():
    return asynccontextmanager(app.dependency_overrides[get_db])()


async def setup(c,h):
    u,t=await register_user_headers(c,"teacher@demo.org","teach01")
    v,s=await register_user_headers(c,"learner@demo.org","learner01")
    w,o=await register_user_headers(c,"other@demo.org","other01")
    payload={"title":"IELTS 7"}
    assert (await c.post(P+"/classes",json=payload,headers=t)).status_code==403
    assert (await c.post(P+"/apply",headers=t,json={"bio":"English teacher"})).status_code==200
    admin=P+"/admin/"+u["id"]
    assert (await c.put(admin,headers=s,json={"state":"approved"})).status_code==403
    assert (await c.put(admin,headers=h,json={"state":"approved","allowance":8})).status_code==200
    room=(await c.post(P+"/classes",json=payload,headers=t)).json()
    url=P+"/classes/"+room["id"]
    for x,headers in [(v,s),(w,o)]:
        assert (await c.post(P+"/join",headers=headers,json={"code":room["code"]})).json()["state"]=="pending"
        assert (await c.get(url,headers=headers)).status_code==403
        assert (await c.put(url+"/member/"+x["id"]+"?state=active",headers=t)).status_code==200
    return room,t,v,s,w,o


def work(room,**kw):
    return dict(classes=[room["id"]],minutes=10,title="Homework",opens=(utc_now()-timedelta(minutes=3)).isoformat(),
                due=(utc_now()+timedelta(days=1)).isoformat(),**kw)


async def test_homework_review_and_permissions(api_client,auth_headers):
    c=api_client
    room,t,v,s,w,o=await setup(c,auth_headers)
    url=P+"/classes/"+room["id"]
    group=(await c.put(url+"/groups",headers=t,json=dict(title="Team",students=[v["id"]]))).json()
    data=work(room,skill="quiz",scope="group",group=group["id"],questions=[dict(prompt="The colour of the sky",answer="blue")])
    assert (await c.post(P+"/assign",headers=s,json=data)).status_code==403
    aid=(await c.post(P+"/assign",headers=t,json=data)).json()["ids"][0]
    assert not (await c.get(url,headers=o)).json()["assignments"]
    assert (await c.post(P+"/start/"+aid,headers=o)).status_code==403
    assert (await c.get("/api/v1/study/plan",headers=s)).json()["homework"][0]["id"]==aid
    sid=(await c.post(P+"/start/"+aid,headers=s)).json()["id"]
    sub=P+"/submissions/"+sid
    assert (await c.get(sub,headers=t)).status_code==403
    assert "blue" not in (await c.get(sub,headers=s)).text
    assert (await c.put(sub,headers=s,json={"answers":{"1":"blue"},"submit":True})).json()["state"]=="queued"
    assert (await c.put(sub,headers=s,json={"answers":{}})).status_code==409
    async with connect() as db:
        jid=await db.scalar(select(Job.id))
        await process(db,jid)
        await process(db,jid)
    assert (await c.get(sub,headers=t)).json()["result"]["correct"]==1
    assert (await c.get(sub,headers=s)).json()["result"]=={}
    assert (await c.get(sub,headers=o)).status_code==403
    assert (await c.post(P+"/grade/"+sid,headers=o,json=dict(band=8))).status_code==403
    assert (await c.post(P+"/grade/"+sid,headers=t,json=dict(band=8,revise=True,comment="Again"))).status_code==200
    assert (await c.get(sub,headers=s)).json()["grade"]["band"]==8
    assert (await c.post(P+"/start/"+aid,headers=s)).json()["id"]!=sid
    for fmt in ["xlsx","pdf"]:
        export=P+"/report/"+room["id"]+"/"+fmt
        assert (await c.get(export,headers=s)).status_code==403
        result=(await c.get(export,headers=t)).content
        if fmt=="xlsx":
            assert load_workbook(io.BytesIO(result)).active["H2"].value==8
        else:
            assert result.startswith(b"%PDF")
    await c.put(url+"/member/"+v["id"]+"?state=removed",headers=t)
    assert (await c.get(sub,headers=s)).status_code==403


async def test_late_lock_and_invite(api_client,auth_headers):
    c=api_client
    room,t,v,s,w,o=await setup(c,auth_headers)
    url=P+"/classes/"+room["id"]
    await c.post(url+"/rotate",headers=t)
    assert (await c.post(P+"/join",headers=s,json={"code":room["code"]})).status_code==404
    data=work(room,skill="essay",instructions="Write about energy.",grading="manual")
    aid=(await c.post(P+"/assign",headers=t,json=data)).json()["ids"][0]
    sid=(await c.post(P+"/start/"+aid,headers=s)).json()["id"]
    sub=P+"/submissions/"+sid
    await c.put(sub,headers=s,json={"answers":{"text":"Essay"}})
    async with connect() as db:
        row=await db.get(Submission,sid)
        row.until=utc_now()-timedelta(seconds=10)
        await db.commit()
        await maintain(db)
    assert (await c.put(sub,headers=s,json={"answers":{"text":"Edited"}})).status_code==409
    assert (await c.get(sub,headers=t)).json()["answers"]["text"]=="Essay"
    assert (await c.post(P+"/start/"+aid,headers=s)).status_code==409
    assert (await c.post(P+"/batch/"+aid+"?action=remind",headers=t)).json()["count"]==1
    await c.post(url+"/archive",headers=t)
    assert (await c.post(P+"/start/"+aid,headers=o)).status_code==409


async def test_bundle_and_private_attachment(api_client,auth_headers):
    from app.seed import READING_TEST_ID,LISTENING_TEST_ID,WRITING_TEST_ID,SPEAKING_EXAM_TEST_ID
    c=api_client
    room,t,v,s,w,o=await setup(c,auth_headers)
    url=P+"/classes/"+room["id"]
    post=(await c.put(url+"/posts",headers=t,json=dict(kind="material",text="File"))).json()
    file=P+"/files/"+post["id"]
    assert (await c.post(file,files={"file":("đề.txt",b"lesson")},headers=t)).status_code==200
    assert (await c.get(file,headers=s)).content==b"lesson"
    assert (await c.put(url+"/member/"+w["id"]+"?state=removed",headers=t)).status_code==200
    assert (await c.get(file,headers=o)).status_code==403
    tests=dict(reading=READING_TEST_ID,listening=LISTENING_TEST_ID,writing=WRITING_TEST_ID,speaking=SPEAKING_EXAM_TEST_ID)
    data=dict(settings=work(room,skill="reading"),tests=tests)
    result=await c.post(P+"/bundle",headers=t,json=data)
    assert len(result.json()["ids"])==5
    tasks=(await c.get(url,headers=s)).json()["assignments"]
    assert sorted(x["minutes"] for x in tasks)==[15,20,30,40,60]
    for item in tasks:
        aid=item["id"]
        sid=(await c.post(P+"/start/"+aid,headers=s)).json()["id"]
        sub=P+"/submissions/"+sid
        detail=(await c.get(sub,headers=s)).json()
        assert all("accepted_answers" not in q for q in detail["questions"])
        if item["skill"]=="writing":
            await c.put(sub,headers=s,json=dict(answers={"text":"An example essay for class. "*40},submit=True))
            async with connect() as db:
                job=await db.scalar(select(Job).where(Job.submission==sid))
                await process(db,job.id)
            d=(await c.get(sub,headers=t)).json()
            assert d["simulation"] and d["state"]=="review"


async def test_teacher_scope_and_quota(api_client,auth_headers,monkeypatch):
    from app.config import settings
    from app.models.classroom import Quota
    from app.workers import classroom
    c=api_client
    room,t,v,s,w,o=await setup(c,auth_headers)
    await c.post(P+"/apply",headers=o,json=dict(bio="Teaching in an unrelated class"))
    await c.put(P+"/admin/"+w["id"],headers=auth_headers,json={"state":"approved"})
    data=work(room,skill="writing",scope="selected",students=[v["id"]],instructions="Discuss cities.",grading="auto",payer="student")
    assert (await c.post(P+"/assign",headers=o,json=data)).status_code==403
    aid=(await c.post(P+"/assign",headers=t,json=data)).json()["ids"][0]
    assert (await c.post(P+"/start/"+aid,headers=s)).status_code==409
    sid=(await c.post(P+"/start/"+aid+"?consent=true",headers=s)).json()["id"]
    sub=P+"/submissions/"+sid
    await c.put(sub,headers=s,json=dict(answers=dict(text="A new city."),submit=True))
    assert (await c.get(sub,headers=o)).status_code==403
    monkeypatch.setattr(settings,"llm_provider","groq")
    async with connect() as db:
        jid=await db.scalar(select(Job.id))
        await process(db,jid)
    assert (await c.get(sub,headers=t)).json()["result"]["message"]
    await c.put(P+"/admin/"+v["id"],headers=auth_headers,json={"allowance":1})
    await c.post(P+"/retry/"+sid,headers=t)
    async def fake(*args):
        return dict(band=6.5,simulation=False)
    monkeypatch.setattr(classroom,"evaluate",fake)
    async with connect() as db:
        await process(db,jid)
        await process(db,jid)
        assert (await db.get(Quota,v["id"])).used==1
    assert (await c.get(sub,headers=s)).json()["band"]==6.5
