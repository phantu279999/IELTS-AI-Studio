import json
from types import SimpleNamespace
from unittest.mock import patch

import pytest
from conftest import register_user_headers
from app.engines.groq_provider import GroqLLMProvider
from app.engines.gemini_provider import GeminiLLMProvider
from app.engines.llm_base import LLMProvider
from app.engines.writing_pipeline import WritingScoringPipeline, CRITERIA_ORDER, MockLLMProvider
from app.config import settings
from app.seed import WRITING_TEST_ID

ESSAY = "There is many reasons to invest in education. " * 40


class Provider(LLMProvider):
    model_version = "fixture-v2"
    provider_name = "groq"

    def __init__(self):
        self.calls = []

    async def generate_json(self, system_prompt, user_prompt, schema, **kwargs):
        self.calls.append((system_prompt, user_prompt))
        data = json.loads(user_prompt)
        if "action" in data:
            return schema(text="A new essay.")
        issues = [dict(criterion=CRITERIA_ORDER[3], original="There is many",
                       replacement="There are many", category="agreement",
                       start_offset=0, end_offset=13, explanation_vi="Chia số nhiều.")]
        return schema(
            prompt_requirements=dict(task_number=2, min_words=250, prompt_type="discussion",
                expected_register="academic", required_elements=["Nêu quan điểm", "Chứng minh"],
                checks=[dict(status="met",quote="education",suggestion_vi="Tốt"),
                        dict(status="met",quote="fake quote",suggestion_vi="")]),
            criteria=[dict(criterion=c, band=6, summary_vi="Khá", strengths=[], weaknesses=[],
                           issues=issues if i == 3 else [],
                           dimensions=[dict(name="Clarity",level=3,reason_vi="Khá",quote="education")])
                      for i,c in enumerate(CRITERIA_ORDER)])


async def submit(client, headers):
    response = await client.post("/api/v1/sessions", json={"test_id":WRITING_TEST_ID}, headers=headers)
    sid = response.json()["id"]
    url = "/api/v1/sessions/" + sid
    await client.patch(url + "/answers",json={"writing_task2_text": ESSAY}, headers=headers)
    result = await client.post(url+"/submit",headers=headers)
    assert result.status_code == 200
    return sid, result.json()


@pytest.mark.asyncio
async def test_batched_and_grounded():
    provider = Provider()
    pipe = WritingScoringPipeline(provider, lazy=True)
    output = await pipe.score_submission(task2_prompt="Discuss.",task2_essay=ESSAY)
    assert len(provider.calls) == 1
    assert "ANTI-INFLATION" in provider.calls[0][0]
    assert ESSAY not in provider.calls[0][0]
    assert output.task2.prompt_requirements.checks[1].status == "unverified"
    assert output.task2.prompt_requirements.checks[0].status == "met"
    assert output.task2.upgraded_revision == ""
    assert output.evidence["task2"]["skill_version"].startswith("writing-2-")


@pytest.mark.asyncio
async def test_duplicate_criteria_rejected():
    class Bad(Provider):
        async def generate_json(self,*args,**kwargs):
            obj = await super().generate_json(*args, **kwargs)
            obj.criteria[-1] = obj.criteria[0]
            return obj
    with pytest.raises(ValueError,match="criterion"):
        await WritingScoringPipeline(Bad(), lazy=True).score_submission(task2_essay=ESSAY)


def test_cache_accounting():
    for provider,response in [
        (GroqLLMProvider(api_key="test", client=object()),SimpleNamespace(usage=SimpleNamespace(
            prompt_tokens=800, prompt_tokens_details={"cached_tokens":512}))),
        (GeminiLLMProvider(api_key="test", client=object()),SimpleNamespace(usage_metadata=SimpleNamespace(
            prompt_token_count=800,cached_content_token_count=512)))]:
        provider._record_usage(response,1)
        assert provider.get_usage_stats().cached_token_count == 512
        assert provider.get_usage_stats().prompt_token_count == 800


@pytest.mark.asyncio
async def test_notebook_and_tutor(api_client, auth_headers):
    c, h = api_client, auth_headers
    _,other = await register_user_headers(c,"other@example.org","otheruser")
    p = Provider()
    root="/api/v1/me/writing"
    with patch("app.routers.sessions._build_llm_provider",return_value=p):
        sid, result=await submit(c,h)
    assert result["result"]["overall_band"]==6
    notes=root+"/notebook"
    item=(await c.get(notes,headers=h)).json()["items"][0]
    assert item["original"]=="There is many"
    assert (await c.get(notes,headers=other)).json()["items"]==[]
    url=root+"/review/"+item["id"]
    assert (await c.put(url,json={"saved":True},headers=other)).status_code==404
    assert (await c.put(url,json={"saved":True},headers=h)).json()["saved"]
    assert not (await c.put(url,json={"answer":"no"},headers=h)).json()["done"]
    assert (await c.put(url,json={"answer":item["replacement"]},headers=h)).json()["done"]
    assert (await c.get(notes,headers=h)).json()["items"][0]["tries"]==2
    with patch("app.routers.notebook.build_llm_provider",return_value=p):
        for kind in ("sample","upgrade"):
            endpoint=f"{root}/{sid}/2/{kind}"
            assert (await c.post(endpoint,headers=other)).status_code==404
            assert not (await c.post(endpoint,headers=h)).json()["cached"]
            assert (await c.post(endpoint,headers=h)).json()["cached"]
    assert len(p.calls)==3
    assert "essay" not in json.loads(p.calls[1][1])
    assert json.loads(p.calls[2][1])["essay"]==ESSAY


@pytest.mark.asyncio
async def test_prompt_publish_and_access(api_client, auth_headers):
    url="/api/v1/admin/skills/2"
    c=api_client
    _,other=await register_user_headers(c,"other@example.org","otheruser")
    assert (await c.get(url,headers=other)).status_code==403
    base=(await c.get(url,headers=auth_headers)).json()["versions"][0]
    update=dict(previous=base["version"],text=base["text"]+"\nExtra instructions")
    assert (await c.post(url,json=update,headers=auth_headers)).status_code==200
    assert (await c.post(url,json=update,headers=auth_headers)).status_code==409
    p=Provider()
    with patch("app.routers.sessions._build_llm_provider",return_value=p):
        await submit(c,auth_headers)
    assert "Extra instructions" in p.calls[0][0]


@pytest.mark.asyncio
async def test_missing_provider_not_a_simulated_grade(api_client,auth_headers,monkeypatch):
    monkeypatch.setattr(settings,"llm_provider","auto")
    with patch("app.routers.sessions._build_llm_provider",return_value=MockLLMProvider()):
        _,out=await submit(api_client,auth_headers)
    assert out["session"]["status"]=="NEEDS_RETRY"
    assert "overall_band" not in out["result"]


@pytest.mark.asyncio
async def test_equal_trend_windows_and_no_simulation(api_client, auth_headers, monkeypatch):
    monkeypatch.setattr(settings, "llm_provider", "mock")
    with patch("app.routers.sessions._build_llm_provider", return_value=MockLLMProvider()):
        _, out = await submit(api_client, auth_headers)
        assert out["result"]["evidence"]["simulation"] is True
    with patch("app.routers.sessions._build_llm_provider", return_value=Provider()):
        for _ in range(2):
            await submit(api_client, auth_headers)
    data = (await api_client.get("/api/v1/me/writing/notebook", headers=auth_headers)).json()
    assert data["attempts"] == 2
    assert data["window"] == 1
    assert data["trends"] == [dict(category="agreement", previous=1, current=1)]
