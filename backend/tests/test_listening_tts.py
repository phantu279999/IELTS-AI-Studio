import pytest

from app.engines import listening_tts


def test_clean_transcript_strips_timestamps():
    raw = "[00:05] Welcome to the city museum.\n[12.50] Please leave your bags at the desk.\n\n[01:02:03] Enjoy your visit."
    cleaned = listening_tts.clean_transcript_for_tts(raw)
    assert cleaned == (
        "Welcome to the city museum.\n"
        "Please leave your bags at the desk.\n"
        "Enjoy your visit."
    )


@pytest.mark.asyncio
async def test_synthesize_uses_edge_tts_primary(monkeypatch):
    fake_mp3 = b"ID3" + b"\x00" * 200

    async def fake_edge(text: str, voice: str, rate: float, timeout_seconds: float = 45.0) -> bytes:
        assert "Welcome" in text
        assert voice == "en-GB-RyanNeural"
        assert rate == 1.0
        return fake_mp3

    monkeypatch.setattr(listening_tts, "_synthesize_with_edge_tts", fake_edge)

    res = await listening_tts.synthesize_listening_audio(
        "[00:01] Welcome to the IELTS listening test.",
        voice="en-GB-RyanNeural",
        rate=1.0,
    )
    assert res.engine == "edge-tts"
    assert res.mime_type == "audio/mpeg"
    assert res.extension == ".mp3"
    assert res.audio_bytes == fake_mp3


@pytest.mark.asyncio
async def test_synthesize_falls_back_to_espeak(monkeypatch):
    async def broken_edge(*args, **kwargs):
        raise ConnectionError("offline")

    monkeypatch.setattr(listening_tts, "_synthesize_with_edge_tts", broken_edge)

    res = await listening_tts.synthesize_listening_audio(
        "Hello students, please open your test booklet.",
        voice="en-GB-SoniaNeural",
        rate=1.0,
    )
    assert res.engine == "espeak-ng"
    assert res.mime_type in ("audio/mpeg", "audio/wav")
    assert len(res.audio_bytes) > 100


@pytest.mark.asyncio
async def test_generate_audio_endpoints_admin_and_user(api_client, monkeypatch):
    fake_mp3 = b"ID3" + b"\x11" * 256

    async def fake_edge(text: str, voice: str, rate: float, timeout_seconds: float = 45.0) -> bytes:
        return fake_mp3

    monkeypatch.setattr(listening_tts, "_synthesize_with_edge_tts", fake_edge)

    login = await api_client.post(
        "/api/v1/auth/login",
        json={"identifier": "admin@ielts.local", "password": "Admin123456!"},
    )
    assert login.status_code == 200
    headers = {"Authorization": f"Bearer {login.json()['access_token']}"}

    # Admin endpoint
    admin_resp = await api_client.post(
        "/api/v1/admin/materials/generate-audio",
        headers=headers,
        json={"text": "Section one. You will hear a conversation.", "voice": "en-GB-SoniaNeural", "rate": 1.0},
    )
    assert admin_resp.status_code == 200, admin_resp.text
    admin_data = admin_resp.json()
    assert admin_data["engine"] == "edge-tts"
    assert admin_data["audio_url"].startswith("/api/v1/speaking/audio/admin_uploads/")

    # Stored audio is streamable
    stream_resp = await api_client.get(admin_data["audio_url"])
    assert stream_resp.status_code == 200
    assert stream_resp.content == fake_mp3

    # User my-materials endpoint
    user_resp = await api_client.post(
        "/api/v1/my-materials/generate-audio",
        headers=headers,
        json={"text": "Section two. Listen carefully to the guide.", "voice": "en-US-JennyNeural", "rate": 0.9},
    )
    assert user_resp.status_code == 200, user_resp.text
    user_data = user_resp.json()
    assert user_data["engine"] == "edge-tts"
    assert "/api/v1/speaking/audio/user_" in user_data["audio_url"]
