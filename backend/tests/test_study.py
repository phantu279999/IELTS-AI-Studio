import io
from contextlib import asynccontextmanager
from datetime import timedelta
from unittest.mock import patch
from zipfile import ZipFile
import pytest
from conftest import register_user_headers
from app.main import app
from app.database import get_db
from app.models.entities import ExamSession,utc_now,WritingNote
from app.seed import READING_TEST_ID as READ, WRITING_TEST_ID as WRITE, LISTENING_TEST_ID as LISTEN
from app.workers.deadlines import sweep
from app.engines.costs import cost,Budget
from app.routers.imports import preview
from test_writing_v2 import submit,ESSAY,Provider

pytestmark=pytest.mark.asyncio
p="/api/v1"
sessions=p+"/sessions"
study=p+"/study"


async def test_late_and_auto_submit(api_client,auth_headers):
    c,h=api_client,auth_headers
    factory=asynccontextmanager(app.dependency_overrides[get_db])
    for tid in [READ,WRITE]:
        s=(await c.post(sessions,json=dict(test_id=tid),headers=h)).json()
        assert s["deadline"] and s["server_now"]
        url=sessions+"/"+s["id"]
        async with factory() as db:
            row=await db.get(ExamSession,s["id"])
            row.deadline=utc_now()-timedelta(seconds=5)
            await db.commit()
        assert (await c.patch(url+"/answers",headers=h,json={"answers":{"late":"a"}})).status_code==409
        await sweep(factory)
        await sweep(factory)
        result=(await c.get(url,headers=h)).json()["session"]
        assert result["is_locked"] and not result["answers"]
        assert result["status"]==("COMPLETED" if tid==READ else "FAILED")
        assert (await c.post(url+"/submit",headers=h)).status_code==409


async def test_modes(api_client,auth_headers):
    for mode in ["learn","practice","exam"]:
        data=(await api_client.post(sessions,json=dict(test_id=READ,mode=mode),headers=auth_headers)).json()
        assert bool(data["deadline"])==(mode=="exam")
        detail=(await api_client.get(sessions+"/"+data["id"],headers=auth_headers)).json()
        assert bool(detail["test"]["questions"][0]["accepted_answers"])==(mode=="learn")


async def test_rooms(api_client,auth_headers):
    c,h=api_client,auth_headers
    _,other=await register_user_headers(c,"other@example.net","roomtester")
    r=p+"/rooms"
    room=dict(title="Practice",tests=[READ,LISTEN])
    later=await c.post(r,json={**room,"start":(utc_now()+timedelta(hours=1)).isoformat()},headers=h)
    url=r+"/"+later.json()["code"]+"?advance=true"
    assert not (await c.post(url,headers=h)).json()["items"][0]["sid"]
    url=r+"/"+(await c.post(r,json=room,headers=h)).json()["code"]+"?advance=true"
    first=(await c.post(url,headers=h)).json()["items"]
    assert first[0]["sid"] and not first[1]["sid"]
    assert (await c.post(url,headers=h)).json()["items"]==first
    assert (await c.post(url,headers=other)).json()["items"][0]["sid"]!=first[0]["sid"]
    await c.post(sessions+"/"+first[0]["sid"]+"/submit",headers=h)
    assert (await c.post(url,headers=h)).json()["items"][1]["sid"]


async def test_revision_and_plan(api_client,auth_headers):
    c,h=api_client,auth_headers
    _,other=await register_user_headers(c,"student@example.net","student11")
    sid,r=await submit(c,h)
    assert (await c.put(study+"/goal",headers=h,json=dict(minutes=41,target=7.5))).status_code==200
    url=study+"/writing/"+sid+"/2"
    for action in ("save","grade"):
        result=(await c.post(url,headers=h,json=dict(text=ESSAY+" New sentence.",action=action,assisted=True))).json()
        assert result["assisted"]
    assert result["simulation"] and result["result"]["criteria"]
    report=(await c.get(url,headers=h)).json()
    assert len(report["versions"])==2 and report["target"]==7.5
    assert (await c.get(url,headers=other)).status_code==404
    assert (await c.get(sessions+"/"+sid,headers=h)).json()["session"]["writing_task2_text"]==ESSAY
    plan=(await c.get(study+"/plan",headers=h)).json()
    assert sum(t["minutes"] for t in plan["tasks"])==41 and plan["scores"]["writing"] is None
    assert (await c.put(study+"/daily",headers=h,json={"task":plan["tasks"][0]["key"],"done":True})).status_code==200
    assert (await c.get(study+"/plan",headers=h)).json()["tasks"][0]["done"]
    assert not (await c.get(study+"/plan",headers=other)).json()["configured"]
    assert (await c.post(study+"/coach",headers=h)).status_code==503


async def test_import_evidence(api_client,auth_headers):
    c,h=api_client,auth_headers
    passage="The lake is blue."
    data=(passage+"\nWhat colour? | blue | "+passage).encode()
    text=(await c.post(p+"/imports/text",files={"file":("source.txt",data)},headers=h)).json()["text"]
    result=(await c.post(p+"/imports/outline",json={"text":text,"skill":"reading"},headers=h)).json()
    assert result["questions"][0]["answer"]=="blue"
    test=(await c.post(p+"/my-materials",headers=h,json=dict(skill="reading",title="New lake",
        passage_content=passage,questions=[dict(prompt="What colour?",accepted_answers=["blue"],evidence=passage)]))).json()
    assert test["visibility"]=="private"
    sid=(await c.post(sessions,json=dict(test_id=test["id"]),headers=h)).json()["id"]
    scored=(await c.post(sessions+"/"+sid+"/submit",headers=h)).json()
    assert scored["result"]["details"][0]["source_quote"]==passage
    buf=io.BytesIO()
    with ZipFile(buf,"w") as doc:
        doc.writestr("word/document.xml",'<w:document xmlns:w="urn:x"><w:p><w:t>One</w:t></w:p></w:document>')
    assert preview(buf.getvalue(),"docx")=="One"


async def test_evaluation_and_limits(api_client,auth_headers):
    c,h=api_client,auth_headers
    _,other=await register_user_headers(c,"trainee@example.net","trainee11")
    url=p+"/admin/evaluation"
    assert (await c.get(url,headers=other)).status_code==403
    version=(await c.get(p+"/admin/skills/2",headers=h)).json()["versions"][0]["version"]
    test=dict(number=2,versions=[version],samples=[dict(question="Why invest in education?",essay=ESSAY,teacher=6)])
    sim=(await c.post(url,headers=h,json=test)).json()
    assert sim["results"][0]["mae"] is None
    with patch("app.routers.study.build_llm_provider",return_value=Provider()):
        real=(await c.post(url,headers=h,json=test)).json()
        assert real["results"][0]["mae"] is not None
    assert len((await c.get(url,headers=h)).json()["history"])==2
    assert cost(Budget(input=1,cached=.5,output=2),dict(prompt_token_count=100,cached_token_count=20,candidates_token_count=5))==.0001
    await c.put(url,headers=h,json=dict(input=1,output=2,daily=.001))
    async with asynccontextmanager(app.dependency_overrides[get_db])() as db:
        db.add(WritingNote(key="usage-test",kind="import",content=dict(usage=dict(prompt_token_count=5000))))
        await db.commit()
    assert (await c.post(url,headers=h,json=test)).status_code==429
