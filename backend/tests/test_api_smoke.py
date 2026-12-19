import pytest


@pytest.mark.asyncio
async def test_health_endpoint(api_client):
    resp = await api_client.get("/api/v1/health")
    assert resp.status_code == 200
    data = resp.json()
    assert data["status"] == "ok"
    assert data["service"] == "ielts-api"


@pytest.mark.asyncio
async def test_list_and_get_seeded_tests(api_client):
    resp = await api_client.get("/api/v1/tests")
    assert resp.status_code == 200
    tests = resp.json()
    assert len(tests) >= 3

    skills = {t["skill"] for t in tests}
    assert {"reading", "listening", "writing"}.issubset(skills)

    for t in tests:
        detail_resp = await api_client.get(f"/api/v1/tests/{t['id']}")
        assert detail_resp.status_code == 200
        detail = detail_resp.json()
        assert detail["id"] == t["id"]


@pytest.mark.asyncio
async def test_reading_session_full_lifecycle_and_lock(api_client, auth_headers):
    tests = (await api_client.get("/api/v1/tests")).json()
    reading_test = next(t for t in tests if t["skill"] == "reading")
    test_detail = (await api_client.get(f"/api/v1/tests/{reading_test['id']}")).json()

    # Create session (auto_start=False if supported, else IN_PROGRESS)
    create_resp = await api_client.post(
        "/api/v1/sessions",
        headers=auth_headers,
        json={"test_id": reading_test["id"], "user_id": "demo-user", "auto_start": False},
    )
    assert create_resp.status_code in (200, 201)
    session = create_resp.json()
    session_id = session["id"]

    if session["status"] == "CREATED":
        start_resp = await api_client.post(f"/api/v1/sessions/{session_id}/start", headers=auth_headers)
        assert start_resp.status_code == 200
        session = start_resp.json()

    assert session["status"] == "IN_PROGRESS"
    assert session["is_locked"] is False

    # Auto-save answers
    first_q_id = test_detail["questions"][0]["id"]
    patch_resp = await api_client.patch(
        f"/api/v1/sessions/{session_id}/answers",
        headers=auth_headers,
        json={"answers": {first_q_id: "TRUE"}},
    )
    assert patch_resp.status_code == 200
    assert patch_resp.json()["answers"][first_q_id] == "TRUE"

    # Submit session
    submit_resp = await api_client.post(f"/api/v1/sessions/{session_id}/submit", headers=auth_headers)
    assert submit_resp.status_code == 200
    submit_data = submit_resp.json()
    assert submit_data["session"]["status"] == "COMPLETED"
    assert submit_data["session"]["is_locked"] is True
    assert submit_data["scoring_run"]["is_official"] is False
    assert submit_data["scoring_run"]["score_label"] == "AI Estimated Band Score"
    assert submit_data["result"]["is_official"] is False

    # Verify state history recorded full pipeline transitions
    history_states = [entry["state"] for entry in submit_data["session"]["state_history"]]
    for expected_state in ["IN_PROGRESS", "SUBMITTED", "PREPROCESSING", "SCORING", "QUALITY_CHECK", "COMPLETED"]:
        assert expected_state in history_states

    # Locking check: PATCH after submit must return 409 Conflict
    locked_patch = await api_client.patch(
        f"/api/v1/sessions/{session_id}/answers",
        headers=auth_headers,
        json={"answers": {first_q_id: "FALSE"}},
    )
    assert locked_patch.status_code == 409


@pytest.mark.asyncio
async def test_listening_session_full_lifecycle(api_client, auth_headers):
    tests = (await api_client.get("/api/v1/tests")).json()
    listening_test = next(t for t in tests if t["skill"] == "listening")
    test_detail = (await api_client.get(f"/api/v1/tests/{listening_test['id']}")).json()

    create_resp = await api_client.post(
        "/api/v1/sessions",
        headers=auth_headers,
        json={"test_id": listening_test["id"], "user_id": "demo-user"},
    )
    assert create_resp.status_code in (200, 201)
    session_id = create_resp.json()["id"]

    first_q_id = test_detail["questions"][0]["id"]
    patch_resp = await api_client.patch(
        f"/api/v1/sessions/{session_id}/answers",
        headers=auth_headers,
        json={"answers": {first_q_id: "test answer"}},
    )
    assert patch_resp.status_code == 200

    submit_resp = await api_client.post(f"/api/v1/sessions/{session_id}/submit", headers=auth_headers)
    assert submit_resp.status_code == 200
    data = submit_resp.json()
    assert data["session"]["status"] == "COMPLETED"
    assert data["session"]["is_locked"] is True
    assert data["scoring_run"]["is_official"] is False

    # Locked after submit
    locked_patch = await api_client.patch(
        f"/api/v1/sessions/{session_id}/answers",
        headers=auth_headers,
        json={"answers": {first_q_id: "changed"}},
    )
    assert locked_patch.status_code == 409


@pytest.mark.asyncio
async def test_writing_session_full_lifecycle(api_client, auth_headers):
    tests = (await api_client.get("/api/v1/tests")).json()
    writing_test = next(t for t in tests if t["skill"] == "writing")

    create_resp = await api_client.post(
        "/api/v1/sessions",
        headers=auth_headers,
        json={"test_id": writing_test["id"], "user_id": "demo-user"},
    )
    assert create_resp.status_code in (200, 201)
    session_id = create_resp.json()["id"]

    task1_text = (
        "The chart compares renewable energy generation across four European countries between 2010 and 2020. "
        "Overall, all nations increased their clean energy output substantially, with Country A leading throughout "
        "the decade. A lot of progress occurred after 2015 when solar costs fell sharply. In 2010, Country B "
        "produced only fifteen percent of its electricity from renewables, yet this figure doubled by 2020. "
        "Meanwhile, Country C and Country D experienced steady growth, narrowing the gap with the front-runners "
        "as national policies encouraged wind and solar investment across urban and rural regions alike."
    )
    task2_text = (
        "Many cities are debating whether public funding should focus on expanding public transport or building "
        "more highways. I think prioritizing mass transit is a much more sustainable approach for growing urban "
        "populations. First, new roads often encourage more private car ownership, so traffic congestion quickly "
        "returns. By contrast, metros and bus rapid transit move a lot of commuters efficiently while reducing "
        "carbon emissions and air pollution. Second, accessible public transport supports social inclusion because "
        "students, elderly citizens, and lower-income workers can travel affordably to jobs and schools. Although "
        "road improvements remain necessary in remote rural areas, this is very good only as a complement to strong "
        "urban rail and bus networks. In conclusion, investing primarily in public transit offers lasting economic, "
        "environmental, and social benefits for modern cities."
    )

    patch_resp = await api_client.patch(
        f"/api/v1/sessions/{session_id}/answers",
        headers=auth_headers,
        json={"writing_task1_text": task1_text, "writing_task2_text": task2_text},
    )
    assert patch_resp.status_code == 200

    submit_resp = await api_client.post(f"/api/v1/sessions/{session_id}/submit", headers=auth_headers)
    assert submit_resp.status_code == 200
    data = submit_resp.json()
    assert data["session"]["status"] == "COMPLETED"
    assert data["session"]["is_locked"] is True
    assert data["scoring_run"]["is_official"] is False
    assert data["scoring_run"]["score_label"] == "AI Estimated Band Score"
    assert data["result"]["is_official"] is False
    assert data["result"]["task1"] is not None
    assert data["result"]["task2"] is not None
    assert 0.0 <= data["result"]["overall_band"] <= 9.0

    # Locked after submit
    locked_patch = await api_client.patch(
        f"/api/v1/sessions/{session_id}/answers",
        headers=auth_headers,
        json={"writing_task1_text": "edited after submit"},
    )
    assert locked_patch.status_code == 409


@pytest.mark.asyncio
async def test_vocabulary_topics_words_and_sm2_review(api_client, auth_headers):
    topics_resp = await api_client.get("/api/v1/vocabulary/topics")
    assert topics_resp.status_code == 200
    topics = topics_resp.json()
    assert len(topics) >= 4
    assert all("topic" in t and "total_words" in t and "due_count" in t for t in topics)

    words_resp = await api_client.get("/api/v1/vocabulary/words")
    assert words_resp.status_code == 200
    words = words_resp.json()
    assert len(words) >= 20

    word_id = words[0]["id"]
    review_resp = await api_client.post(
        f"/api/v1/vocabulary/words/{word_id}/review",
        headers=auth_headers,
        json={"rating": "good", "user_id": "demo-user"},
    )
    assert review_resp.status_code == 200
    review_data = review_resp.json()
    assert review_data["word_id"] == word_id
    assert review_data["repetitions"] == 1
    assert review_data["interval_days"] == 1
    assert review_data["quality"] == 4
    assert review_data["ease_factor"] >= 1.3
    assert review_data["next_review_at"]
