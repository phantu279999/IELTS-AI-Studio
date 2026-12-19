import json

import pytest

from tests.test_speaking_pipeline import make_clean_speech_wav


@pytest.mark.asyncio
async def test_speaking_full_session_lifecycle(api_client, auth_headers):
    # 1. Verify seeded Speaking test in GET /api/v1/tests
    tests_resp = await api_client.get("/api/v1/tests")
    assert tests_resp.status_code == 200
    tests = tests_resp.json()
    speaking_test = next((t for t in tests if t["skill"] == "speaking"), None)
    assert speaking_test is not None
    assert speaking_test["question_count"] == 10

    # 2. Create session with auto_start=False -> CREATED -> POST /start -> IN_PROGRESS
    create_resp = await api_client.post(
        "/api/v1/sessions",
        headers=auth_headers,
        json={"test_id": speaking_test["id"], "user_id": "demo-user", "auto_start": False},
    )
    assert create_resp.status_code in (200, 201)
    session = create_resp.json()
    session_id = session["id"]
    assert session["status"] == "CREATED"
    assert session["skill"] == "speaking"

    start_resp = await api_client.post(f"/api/v1/sessions/{session_id}/start", headers=auth_headers)
    assert start_resp.status_code == 200
    assert start_resp.json()["status"] == "IN_PROGRESS"

    # 3. Inspect Speaking session detail -> 10 questions (4 Part 1, 2 Part 2, 4 Part 3)
    detail_resp = await api_client.get(f"/api/v1/speaking/sessions/{session_id}", headers=auth_headers)
    assert detail_resp.status_code == 200
    detail = detail_resp.json()
    questions = detail["speaking_test"]["questions"]
    assert len(questions) == 10
    assert sum(1 for q in questions if q["part"] == 1) == 4
    assert sum(1 for q in questions if q["part"] == 2) == 2
    assert sum(1 for q in questions if q["part"] == 3) == 4

    clean_wav = make_clean_speech_wav(2.5)

    # 4. Mic check with synthetic clean WAV
    mic_resp = await api_client.post(
        f"/api/v1/speaking/sessions/{session_id}/mic-check",
        headers=auth_headers,
        files={"file": ("mic_check.wav", clean_wav, "audio/wav")},
    )
    assert mic_resp.status_code == 200
    mic_data = mic_resp.json()
    assert mic_data["is_acceptable"] is True
    assert mic_data["insufficient_audio_quality"] is False

    # 5. Upload Speaking answer with metadata
    first_q = questions[0]
    disconnect_events = [{"type": "offline", "timestamp": "2026-12-03T10:00:00Z"}]
    upload_resp = await api_client.post(
        f"/api/v1/speaking/sessions/{session_id}/answers",
        headers=auth_headers,
        files={"file": ("answer_p1_q1.wav", clean_wav, "audio/wav")},
        data={
            "question_id": first_q["id"],
            "part": str(first_q["part"]),
            "started_at": "2026-12-03T10:00:00Z",
            "ended_at": "2026-12-03T10:00:15Z",
            "prep_duration_sec": "0",
            "speaking_duration_sec": "15.0",
            "replay_count": "1",
            "disconnect_events": json.dumps(disconnect_events),
        },
    )
    assert upload_resp.status_code in (200, 201)
    answer_data = upload_resp.json()
    assert answer_data["question_id"] == first_q["id"]
    assert answer_data["part"] == first_q["part"]
    assert answer_data["replay_count"] == 1
    assert answer_data["audio_url"].startswith(f"/api/v1/speaking/audio/{session_id}/")

    # 6. Stream uploaded audio back via GET /api/v1/speaking/audio/{session_id}/{filename}
    audio_resp = await api_client.get(answer_data["audio_url"])
    assert audio_resp.status_code == 200
    assert audio_resp.content == clean_wav
    assert audio_resp.headers.get("accept-ranges") == "bytes"

    # 7. Submit Speaking session synchronously (sync=true)
    submit_resp = await api_client.post(
        f"/api/v1/speaking/sessions/{session_id}/submit?sync=true",
        headers=auth_headers,
    )
    assert submit_resp.status_code == 200
    submit_data = submit_resp.json()
    assert submit_data["session"]["status"] == "COMPLETED"
    assert submit_data["session"]["is_locked"] is True

    # Verify state history contains full state machine transitions
    history_states = [entry["state"] for entry in submit_data["session"]["state_history"]]
    for expected_state in ["IN_PROGRESS", "SUBMITTED", "PREPROCESSING", "SCORING", "QUALITY_CHECK", "COMPLETED"]:
        assert expected_state in history_states

    # Verify official disclaimer & 4 criteria + question_feedbacks
    assert submit_data["scoring_run"]["is_official"] is False
    assert submit_data["scoring_run"]["score_label"] == "AI Estimated Band Score"
    result = submit_data["result"]
    assert result["is_official"] is False
    assert result["score_label"] == "AI Estimated Band Score"
    assert len(result["criteria"]) == 4
    assert len(result["question_feedbacks"]) == 1

    # 8. Locking check: uploading another answer after submit must return 409 Conflict
    locked_upload = await api_client.post(
        f"/api/v1/speaking/sessions/{session_id}/answers",
        headers=auth_headers,
        files={"file": ("late.wav", clean_wav, "audio/wav")},
        data={
            "question_id": first_q["id"],
            "part": str(first_q["part"]),
        },
    )
    assert locked_upload.status_code == 409
