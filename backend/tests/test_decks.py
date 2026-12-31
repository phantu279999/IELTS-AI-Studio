import io
import shutil
from unittest.mock import AsyncMock
import pytest
from openpyxl import Workbook
from conftest import register_user_headers
from app.routers import decks

pytestmark = pytest.mark.asyncio
p = "/api/v1/decks"


async def test_personal_deck(api_client, auth_headers):
    c, h = api_client, auth_headers
    _, other = await register_user_headers(c, "alice@example.org", "alice1")
    d = (await c.post(p, headers=h, json={"title": "Nature"})).json()
    assert d["visibility"] == "private"
    url = p + "/" + d["id"]
    assert (await c.get(url, headers=other)).status_code == 404
    card = dict(word="spring", meaning_vi="mùa xuân", note="secret")
    cards = [card, dict(card, word=" SPRING "), dict(card, meaning_vi="suối")]
    assert (await c.post(url+"/cards", headers=h, json=dict(cards=cards))).json() == {"added": 2, "skipped": 1}
    data = (await c.get(url, headers=h)).json()
    item = url+"/cards/"+data["cards"][0]["id"]
    assert (await c.delete(item, headers=other)).status_code == 404
    for rating in ["good","good","again"]:
        result = (await c.post(item+"/review", headers=h, json=dict(rating=rating))).json()
    assert result["progress"]["errors"] == 1 and result["progress"]["attempts"] == 3
    async def visibility(v):
        return (await c.put(url, headers=h, json=dict(title="Nature",visibility=v))).json()
    link = url+"?key="+(await visibility("link"))["share_key"]
    assert (await c.get(url)).status_code == 404
    shared = (await c.get(link)).json()
    assert "progress" not in shared["cards"][0] and "note" not in shared["cards"][0]
    copy = (await c.post(link.replace("?","/copy?"), headers=other)).json()
    assert copy["visibility"] == "private"
    cloned = (await c.get(p+"/"+copy["id"],headers=other)).json()["cards"]
    assert all(not x["note"] and not x["progress"] for x in cloned)
    await visibility("private")
    assert (await c.get(link)).status_code == 404
    await visibility("public")
    assert (await c.get(p+"?public=true")).json()[0]["total"] == 2
    assert (await c.put(item,headers=h,json=dict(word="river"))).json()["progress"] == {}
    assert (await c.delete(item,headers=h)).status_code == 200
    assert (await c.delete(url,headers=h)).status_code == 200


async def test_import(api_client, auth_headers):
    book = Workbook()
    book.active.append(["Từ","Nghĩa"])
    book.active.append(["river","sông"])
    buf = io.BytesIO()
    book.save(buf)
    for name,data in [("a.xlsx",buf.getvalue()), ("a.csv","\ufeffword,meaning_vi\nriver,sông".encode())]:
        r = await api_client.post(p+"/parse",headers=auth_headers, files={"file": (name,data)})
        assert r.json() == [dict(word="river",meaning_vi="sông")]
    r = await api_client.post(p+"/parse",headers=auth_headers,files={"file":("a.txt",b"test\n"*501)})
    assert r.status_code == 422
    r = await api_client.post(p+"/extract",headers=auth_headers,json=dict(text="River river valley"))
    assert r.json() == ["river","valley"]


async def test_dictionary(api_client,auth_headers,monkeypatch):
    ask = AsyncMock(return_value=decks.Entries(entries=[decks.Lexeme(word="kingfisher",meaning_vi="chim bói cá")]))
    monkeypatch.setattr(decks,"ask",ask)
    for context,hits in [("my private passage",0),("",0),("",1),("another passage",0)]:
        result = await api_client.post(p+"/generate",headers=auth_headers,json=dict(words=["kingfisher"],context=context))
        assert result.json()["cached"] == hits
    assert ask.await_count == 3


async def test_speech(api_client,auth_headers,monkeypatch,tmp_path):
    if not any(shutil.which(x) for x in ["espeak-ng","espeak","ffmpeg"]):
        pytest.skip("Local speech engine unavailable")
    monkeypatch.setattr(decks.settings,"tts_cache_dir",str(tmp_path))
    for hit in (False,True):
        r = await api_client.post(p+"/speech",headers=auth_headers,json=dict(text="sustainable development"))
        assert r.json()["audio"].startswith("data:audio/wav;base64,UklGR") and r.json()["cached"] is hit


async def test_lookup_word_or_phrase(api_client,monkeypatch):
    async def fake_translate(_client, text):
        return f"nghĩa của {text}"

    async def fake_dict(_client, word):
        return dict(ipa="/test/", part_of_speech="noun", definition="a sample test", example_sentence="This is a test.", synonyms="trial")

    monkeypatch.setattr(decks, "_fetch_google_translate_vi", fake_translate)
    monkeypatch.setattr(decks, "_fetch_dictionary_en", fake_dict)

    r = await api_client.post(p+"/lookup", json=dict(text="resilience", context="Urban resilience matters."))
    assert r.status_code == 200, r.text
    data = r.json()
    assert data["word"] == "resilience"
    assert data["meaning_vi"] == "nghĩa của resilience"
    assert data["ipa"] == "/test/"
    assert data["source"] == "online"
