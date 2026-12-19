import base64
import json
from io import BytesIO
from unittest.mock import patch

from PIL import Image
import pytest
from fastapi import HTTPException

from app.engines.llm_base import LLMProvider
from app.engines.gemini_provider import GeminiLLMProvider
from app.engines.writing_pipeline import CRITERIA_ORDER, WritingScoringPipeline, OpenAIProvider
from app.routers.notebook import TutorText
from app.visuals import normalize, attachments
from conftest import register_user_headers

ROOT = "/api/v1"
MINE = ROOT + "/my-materials"
SESSIONS = ROOT + "/sessions"


def image(fmt="PNG", color="orange"):
    buf = BytesIO()
    Image.new("RGB", (120, 90), color).save(buf, format=fmt)
    return f"data:image/{fmt.lower()};base64," + base64.b64encode(buf.getvalue()).decode()


def material():
    return dict(skill="writing", title="Figures", task1_prompt="Compare the two figures.",
                task2_prompt="Discuss.", task1_charts=[image(), image("WEBP","blue")], task1_chart_type="mixed")


@pytest.mark.parametrize("source", ["bad", "data:image/png;base64,AAAA", "data:text/html;base64,AAAA",
                                     "data:image/jpeg;base64,!", "data:image/png;base64,"+"A"*7000000],
                         ids=["plain","invalid","format","encoding","oversize"])
def test_invalid_image(source):
    with pytest.raises(HTTPException):
        normalize(source)


@pytest.mark.asyncio
async def test_save_edit_session_and_privacy(api_client):
    c=api_client
    _, h=await register_user_headers(c,"taskowner@example.com","taskowner")
    _, other=await register_user_headers(c,"reader@example.com","reader")
    created=await c.post(MINE,json=material(),headers=h)
    assert created.status_code==201,created.text[:200]
    item=created.json()
    images=item["task1_charts"]
    assert len(images)==2 and images[0]!=images[1]
    assert all(x.startswith("data:image/jpeg;base64,") for x in images)
    url=MINE+"/"+item["id"]
    for prefix in (MINE,ROOT+"/tests",ROOT+"/library/materials"):
        assert (await c.get(prefix+"/"+item["id"],headers=other)).status_code in (403,404)
    sid=(await c.post(SESSIONS,headers=h,json={"test_id":item["id"]})).json()["id"]
    updated=(await c.patch(url,json=dict(task1_charts=images[::-1],task1_prompt="Changed"),headers=h)).json()
    assert updated["task1_charts"]==images[::-1]
    assert (await c.patch(url,json=dict(task1_charts=[]),headers=h)).json()["task1_charts"]==[]
    session=(await c.get(SESSIONS+"/"+sid,headers=h)).json()["test"]
    assert session["task1_charts"]==images
    assert session["task1_prompt"]==material()["task1_prompt"]
    assert session["task1_chart_type"]=="mixed"
    for invalid in (dict(task1_charts=["bad"]),dict(task1_charts=images*2),dict(task1_chart_type="xx")):
        assert (await c.patch(url,headers=h,json=invalid)).status_code==422
    assert (await c.get(url,headers=h)).json()["task1_charts"]==[]


class Fake(LLMProvider):
    provider_name="openai"
    model_version="example"
    def __init__(self,mode="good"):
        self.mode=mode
        self.calls=[]

    async def generate_json(self,system_prompt,user_prompt,schema,media_parts=None,**kwargs):
        data=json.loads(user_prompt)
        self.calls.append((data,media_parts))
        if self.mode=="fail":
            raise ValueError("unsupported")
        if schema is TutorText:
            return TutorText(text="The figures compare...")
        val={}
        if media_parts:
            val["visual_checks"]=[dict(figure=1,quote="The figure",verdict="supported",evidence_vi="Khớp."),
                                  dict(figure=2,quote="The figure" if self.mode=="good" else "invented",
                                       verdict="mismatch",evidence_vi="Sai đơn vị.")]
        return schema(**val,prompt_requirements=dict(task_number=data["task_number"],prompt_type="mixed",
            required_elements=["Compare"],min_words=150,expected_register="academic",
            checks=[dict(status="met",quote="The figure",suggestion_vi="Tốt")]),
            criteria=[dict(criterion=k,band=6,summary_vi="Khá",strengths=[],weaknesses=[],issues=[],
            dimensions=[dict(name="Evidence",level=3,quote="The figure",reason_vi="Khá")]) for k in CRITERIA_ORDER])


@pytest.mark.asyncio
async def test_submit_both_and_tutor(api_client,auth_headers):
    c,h=api_client,auth_headers
    item=(await c.post(ROOT+"/admin/materials",json=material(),headers=h)).json()
    sid=(await c.post(SESSIONS,headers=h,json={"test_id":item["id"]})).json()["id"]
    url=SESSIONS+"/"+sid
    await c.patch(url+"/answers",headers=h,json=dict(writing_task1_text="The figure shows data. "*50,
                                                     writing_task2_text="The figure shows data. "*70))
    text,visual=Fake(),Fake()
    with patch("app.routers.sessions._build_llm_provider",return_value=text),patch(
        "app.routers.sessions.build_vision_provider",return_value=visual):
        out=(await c.post(url+"/submit",headers=h)).json()["result"]
    assert out["task1"]["visual_status"]=="checked"
    assert len(out["task1"]["visual_checks"])==2
    assert out["task2"]["visual_status"]=="none"
    assert len(text.calls)==1 and not text.calls[0][1] and text.calls[0][0]["task_number"]==2
    assert len(visual.calls)==1 and len(visual.calls[0][1])==2
    assert visual.calls[0][0]["chart_type"]=="mixed"
    with patch("app.routers.notebook.build_vision_provider",return_value=visual):
        for action in ("sample","upgrade"):
            path=ROOT+f"/me/writing/{sid}/1/{action}"
            assert not (await c.post(path,headers=h)).json()["cached"]
            assert (await c.post(path,headers=h)).json()["cached"]
    assert len(visual.calls)==3 and all(len(call[1])==2 for call in visual.calls)
    assert "essay" not in visual.calls[1][0]


@pytest.mark.asyncio
@pytest.mark.parametrize("mode",["bad_quote","fail","off"])
async def test_unverified(mode):
    figures=attachments({"task1_charts":[normalize(image())]*2})
    pipe=WritingScoringPipeline(Fake(),lazy=True,vision=None if mode=="off" else Fake(mode),figures=figures)
    out=await pipe.score_submission(task1_prompt="Compare.",task1_essay="The figure shows data. "*50)
    assert out.needs_manual_review
    assert out.task1.visual_status==("review" if mode=="bad_quote" else "unavailable")
    assert all(x.quote!="invented" for x in out.task1.visual_checks)


@pytest.mark.asyncio
async def test_image_payloads():
    figures=attachments({"task1_charts":[normalize(image("JPEG"))]*2})
    gem=GeminiLLMProvider(api_key="test",client=object())
    parts=gem._build_contents("test",figures)
    assert parts[2].inline_data.data==figures[0].data and parts[4].inline_data.mime_type=="image/jpeg"
    with patch("app.engines.writing_pipeline.httpx.AsyncClient") as client:
        from unittest.mock import Mock
        post=client.return_value.__aenter__.return_value.post
        post.return_value=Mock()
        post.return_value.json.return_value={"choices":[{"message":{"content":'{"text":"ok"}'}}]}
        await OpenAIProvider("test").generate_json("role","data",TutorText,media_parts=figures)
        content=post.call_args.kwargs["json"]["messages"][1]["content"]
        assert len(content)==3 and content[1]["image_url"]["url"].startswith("data:image/jpeg;base64,")


def test_provider_selection_and_mock():
    from app.engines.provider_factory import build_vision_provider
    from app.config import Settings
    cfg=Settings(_env_file=None, llm_provider="mock", groq_api_key="test")
    assert build_vision_provider(cfg) is None
    cfg.llm_provider="groq"
    assert build_vision_provider(cfg).provider_name=="groq"
    cfg.vision_provider="off"
    assert build_vision_provider(cfg) is None


@pytest.mark.asyncio
async def test_legacy_url_is_not_verified():
    text=Fake()
    pipe=WritingScoringPipeline(text,lazy=True,external_chart=True,vision=Fake())
    result=await pipe.score_submission(task1_prompt="Compare.",task1_essay="The figure shows data. "*50)
    assert result.needs_manual_review and result.task1.visual_status=="unavailable"
    assert not text.calls[0][1]
