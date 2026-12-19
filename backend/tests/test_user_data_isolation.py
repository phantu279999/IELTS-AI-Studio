import pytest

from tests.conftest import login_as_admin, register_user_headers


@pytest.mark.asyncio
async def test_session_idor_guard_and_admin_review_access(api_client):
    user_a, headers_a = await register_user_headers(
        api_client, "iso_a@example.com", "iso_a", full_name="Isolation User A"
    )
    user_b, headers_b = await register_user_headers(
        api_client, "iso_b@example.com", "iso_b", full_name="Isolation User B"
    )
    admin_headers = await login_as_admin(api_client)

    tests = (await api_client.get("/api/v1/tests")).json()
    reading_test = next(t for t in tests if t["skill"] == "reading")

    # Anonymous cannot create session -> 401
    anon_create = await api_client.post("/api/v1/sessions", json={"test_id": reading_test["id"]})
    assert anon_create.status_code == 401

    # User A creates a session
    create_resp = await api_client.post(
        "/api/v1/sessions",
        headers=headers_a,
        json={"test_id": reading_test["id"]},
    )
    assert create_resp.status_code in (200, 201)
    session_a_id = create_resp.json()["id"]

    # Anonymous accessing User A's session -> 401
    assert (await api_client.get(f"/api/v1/sessions/{session_a_id}")).status_code == 401
    assert (
        await api_client.patch(f"/api/v1/sessions/{session_a_id}/answers", json={"answers": {"q1": "TRUE"}})
    ).status_code == 401
    assert (await api_client.post(f"/api/v1/sessions/{session_a_id}/submit")).status_code == 401

    # User B attempting to read, edit, or submit User A's session -> 403 Forbidden
    assert (await api_client.get(f"/api/v1/sessions/{session_a_id}", headers=headers_b)).status_code == 403
    assert (
        await api_client.patch(
            f"/api/v1/sessions/{session_a_id}/answers",
            headers=headers_b,
            json={"answers": {"q1": "FALSE"}},
        )
    ).status_code == 403
    assert (await api_client.post(f"/api/v1/sessions/{session_a_id}/submit", headers=headers_b)).status_code == 403

    # User A completes their own session
    sub_a = await api_client.post(f"/api/v1/sessions/{session_a_id}/submit", headers=headers_a)
    assert sub_a.status_code == 200
    assert sub_a.json()["session"]["status"] == "COMPLETED"

    # Admin (is_superuser=True) CAN inspect User A's session for MANUAL_REVIEW
    admin_get = await api_client.get(f"/api/v1/sessions/{session_a_id}", headers=admin_headers)
    assert admin_get.status_code == 200
    assert admin_get.json()["session"]["id"] == session_a_id


@pytest.mark.asyncio
async def test_flashcard_sm2_isolation_between_users(api_client):
    _, headers_a = await register_user_headers(
        api_client, "fc_a@example.com", "fc_a", full_name="Flashcard User A"
    )
    _, headers_b = await register_user_headers(
        api_client, "fc_b@example.com", "fc_b", full_name="Flashcard User B"
    )

    # Anonymous cannot access /api/v1/flashcards/*
    assert (await api_client.get("/api/v1/flashcards/due")).status_code == 401
    assert (await api_client.get("/api/v1/flashcards/stats")).status_code == 401

    # Both users initially see the same due cards & 0 studied
    due_a_before = (await api_client.get("/api/v1/flashcards/due?limit=50", headers=headers_a)).json()
    due_b_before = (await api_client.get("/api/v1/flashcards/due?limit=50", headers=headers_b)).json()
    assert len(due_a_before) >= 20
    assert len(due_b_before) == len(due_a_before)

    target_word_id = due_a_before[0]["id"]

    # User A rates target_word_id as "easy" -> interval_days >= 1, next_review_at in the future
    rev_a = await api_client.post(
        f"/api/v1/flashcards/{target_word_id}/review",
        headers=headers_a,
        json={"rating": "easy"},
    )
    assert rev_a.status_code == 200, rev_a.text
    rev_data = rev_a.json()
    assert rev_data["word_id"] == target_word_id
    assert rev_data["repetitions"] == 1
    assert rev_data["interval_days"] >= 1
    assert rev_data["last_rating"] == "easy"

    # User A no longer sees target_word_id in due cards, and studied_count == 1
    due_a_after = (await api_client.get("/api/v1/flashcards/due?limit=50", headers=headers_a)).json()
    assert all(w["id"] != target_word_id for w in due_a_after)

    stats_a = (await api_client.get("/api/v1/flashcards/stats", headers=headers_a)).json()
    assert stats_a["studied_count"] == 1
    assert stats_a["due_today_count"] == stats_a["total_words"] - 1

    # User B STILL sees target_word_id as unstudied & due!
    due_b_after = (await api_client.get("/api/v1/flashcards/due?limit=50", headers=headers_b)).json()
    word_for_b = next((w for w in due_b_after if w["id"] == target_word_id), None)
    assert word_for_b is not None
    assert word_for_b["progress"]["repetitions"] == 0

    stats_b = (await api_client.get("/api/v1/flashcards/stats", headers=headers_b)).json()
    assert stats_b["studied_count"] == 0
    assert stats_b["due_today_count"] == stats_b["total_words"]


@pytest.mark.asyncio
async def test_library_completion_status_and_me_history_stats_isolation(api_client):
    _, headers_a = await register_user_headers(
        api_client, "hist_a@example.com", "hist_a", full_name="History User A"
    )
    _, headers_b = await register_user_headers(
        api_client, "hist_b@example.com", "hist_b", full_name="History User B"
    )

    # 1. Anonymous library -> completion_status is None & latest_band_score is None
    anon_lib = (await api_client.get("/api/v1/library/materials?skill=reading&page_size=50")).json()
    assert len(anon_lib["items"]) >= 1
    for item in anon_lib["items"]:
        assert item["completion_status"] is None
        assert item["latest_session_id"] is None
        assert item["latest_band_score"] is None

    target_test_id = anon_lib["items"][0]["id"]

    # 2. User A completes the Reading test
    sess_resp = await api_client.post(
        "/api/v1/sessions",
        headers=headers_a,
        json={"test_id": target_test_id},
    )
    assert sess_resp.status_code in (200, 201)
    sess_id = sess_resp.json()["id"]

    sub_resp = await api_client.post(f"/api/v1/sessions/{sess_id}/submit", headers=headers_a)
    assert sub_resp.status_code == 200

    # 3. User A sees completion_status == "completed" & latest_band_score on that test
    lib_a = (
        await api_client.get("/api/v1/library/materials?skill=reading&page_size=50", headers=headers_a)
    ).json()["items"]
    item_a = next(m for m in lib_a if m["id"] == target_test_id)
    assert item_a["completion_status"] == "completed"
    assert item_a["latest_session_id"] == sess_id
    assert item_a["latest_band_score"] is not None

    # 4. User B sees completion_status == "not_started" & latest_band_score is None on that exact test
    lib_b = (
        await api_client.get("/api/v1/library/materials?skill=reading&page_size=50", headers=headers_b)
    ).json()["items"]
    item_b = next(m for m in lib_b if m["id"] == target_test_id)
    assert item_b["completion_status"] == "not_started"
    assert item_b["latest_session_id"] is None
    assert item_b["latest_band_score"] is None

    # 5. /api/v1/me/history and /api/v1/me/stats are strictly isolated per user
    assert (await api_client.get("/api/v1/me/history")).status_code == 401
    assert (await api_client.get("/api/v1/me/stats")).status_code == 401

    hist_a = (await api_client.get("/api/v1/me/history", headers=headers_a)).json()
    assert hist_a["total"] == 1
    assert hist_a["items"][0]["id"] == sess_id
    assert hist_a["items"][0]["is_official"] is False
    assert hist_a["items"][0]["band_score"] is not None

    stats_a = (await api_client.get("/api/v1/me/stats", headers=headers_a)).json()
    assert stats_a["total_sessions"] == 1
    assert stats_a["completed_sessions"] == 1
    assert stats_a["average_overall_band"] is not None
    assert stats_a["skill_averages"]["reading"] is not None
    assert len(stats_a["band_trend"]) == 1

    hist_b = (await api_client.get("/api/v1/me/history", headers=headers_b)).json()
    assert hist_b["total"] == 0
    assert hist_b["items"] == []

    stats_b = (await api_client.get("/api/v1/me/stats", headers=headers_b)).json()
    assert stats_b["total_sessions"] == 0
    assert stats_b["completed_sessions"] == 0
    assert stats_b["average_overall_band"] is None
    assert stats_b["band_trend"] == []
