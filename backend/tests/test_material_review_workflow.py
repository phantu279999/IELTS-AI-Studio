import pytest


async def _register(api_client, email: str, username: str, full_name: str = "Creator User") -> dict:
    resp = await api_client.post(
        "/api/v1/auth/register",
        json={
            "email": email,
            "username": username,
            "full_name": full_name,
            "password": "CreatorPass123!",
        },
    )
    assert resp.status_code == 201, resp.text
    return resp.json()


async def _login_admin(api_client) -> dict:
    resp = await api_client.post(
        "/api/v1/auth/login",
        json={"identifier": "admin@ielts.local", "password": "Admin123456!"},
    )
    assert resp.status_code == 200, resp.text
    return resp.json()


def _bearer(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


def _valid_reading_payload(title: str = "Community Reading: Vertical Hydroponics") -> dict:
    return {
        "title": title,
        "description": "User-authored reading test on urban hydroponics.",
        "skill": "reading",
        "test_format": "academic",
        "level": "B2",
        "band_range": "6.0-7.0",
        "exam_type": "IELTS Academic",
        "topic_tags": ["Environment", "Agriculture"],
        "duration_minutes": 20,
        "passage_title": "Vertical Hydroponics in Dense Cities",
        "passage_content": "Vertical hydroponic farms use up to ninety percent less water than traditional agriculture.",
        "questions": [
            {
                "id": "q1",
                "question_number": 1,
                "question_type": "tfng",
                "prompt": "Vertical hydroponic farms use less water than traditional agriculture.",
                "accepted_answers": ["TRUE"],
                "explanation_en": "Directly stated in the passage.",
                "explanation_vi": "Nêu trực tiếp trong bài đọc.",
            }
        ],
    }


@pytest.mark.asyncio
async def test_submit_review_locks_edit_delete_and_withdraw_unlocks(api_client):
    creator = await _register(api_client, "creator1@example.com", "creator1", "Creator One")
    headers = _bearer(creator["access_token"])

    # Create a valid reading material -> starts as draft & private
    create_resp = await api_client.post(
        "/api/v1/my-materials",
        headers=headers,
        json=_valid_reading_payload(),
    )
    assert create_resp.status_code == 201, create_resp.text
    mat = create_resp.json()
    mat_id = mat["id"]
    assert mat["review_status"] == "draft"
    assert mat["visibility"] == "private"

    # Submit for review -> pending_review + submitted_at set
    sub_resp = await api_client.post(f"/api/v1/my-materials/{mat_id}/submit-review", headers=headers)
    assert sub_resp.status_code == 200, sub_resp.text
    sub_data = sub_resp.json()
    assert sub_data["review_status"] == "pending_review"
    assert sub_data["submitted_at"] is not None

    # Locked while pending_review: PATCH and DELETE return 409 Conflict
    patch_locked = await api_client.patch(
        f"/api/v1/my-materials/{mat_id}",
        headers=headers,
        json={"title": "Should Fail While Pending"},
    )
    assert patch_locked.status_code == 409

    del_locked = await api_client.delete(f"/api/v1/my-materials/{mat_id}", headers=headers)
    assert del_locked.status_code == 409

    # Withdraw review -> returns to draft, submitted_at cleared, PATCH succeeds again
    withdraw_resp = await api_client.post(f"/api/v1/my-materials/{mat_id}/withdraw-review", headers=headers)
    assert withdraw_resp.status_code == 200, withdraw_resp.text
    wd_data = withdraw_resp.json()
    assert wd_data["review_status"] == "draft"
    assert wd_data["submitted_at"] is None

    patch_ok = await api_client.patch(
        f"/api/v1/my-materials/{mat_id}",
        headers=headers,
        json={"title": "Updated After Withdraw"},
    )
    assert patch_ok.status_code == 200
    assert patch_ok.json()["title"] == "Updated After Withdraw"

    # Readiness check: reading material with 0 questions cannot be submitted -> 422
    empty_q_resp = await api_client.post(
        "/api/v1/my-materials",
        headers=headers,
        json={
            "title": "Incomplete Reading",
            "skill": "reading",
            "level": "B1",
            "questions": [],
        },
    )
    assert empty_q_resp.status_code == 201
    empty_id = empty_q_resp.json()["id"]
    bad_sub = await api_client.post(f"/api/v1/my-materials/{empty_id}/submit-review", headers=headers)
    assert bad_sub.status_code == 422


@pytest.mark.asyncio
async def test_admin_review_routes_forbidden_for_regular_user(api_client):
    regular = await _register(api_client, "reg_rev@example.com", "reg_rev")
    headers = _bearer(regular["access_token"])

    assert (await api_client.get("/api/v1/admin/reviews")).status_code == 401
    assert (await api_client.get("/api/v1/admin/reviews", headers=headers)).status_code == 403
    assert (
        await api_client.post("/api/v1/admin/reviews/fake-id/approve", headers=headers, json={"is_official": False})
    ).status_code == 403
    assert (
        await api_client.post("/api/v1/admin/reviews/fake-id/reject", headers=headers, json={"reason": "No"})
    ).status_code == 403


@pytest.mark.asyncio
async def test_reject_resubmit_approve_and_unpublish_on_edit(api_client):
    creator = await _register(api_client, "creator2@example.com", "creator2", "Creator Two")
    creator_headers = _bearer(creator["access_token"])
    admin = await _login_admin(api_client)
    admin_headers = _bearer(admin["access_token"])

    # 1. Creator creates & submits material
    create_resp = await api_client.post(
        "/api/v1/my-materials",
        headers=creator_headers,
        json=_valid_reading_payload("Community Reading: Deep Sea Corals"),
    )
    assert create_resp.status_code == 201
    mat_id = create_resp.json()["id"]

    sub_resp = await api_client.post(f"/api/v1/my-materials/{mat_id}/submit-review", headers=creator_headers)
    assert sub_resp.status_code == 200

    # Verify it appears in admin pending queue with owner_name & owner_email
    queue_resp = await api_client.get("/api/v1/admin/reviews", headers=admin_headers)
    assert queue_resp.status_code == 200
    queue_data = queue_resp.json()
    queued_item = next((i for i in queue_data["items"] if i["id"] == mat_id), None)
    assert queued_item is not None
    assert queued_item["owner_email"] == "creator2@example.com"
    assert queued_item["owner_name"]

    # 2. Admin reject without reason or blank reason -> 422
    assert (
        await api_client.post(f"/api/v1/admin/reviews/{mat_id}/reject", headers=admin_headers, json={})
    ).status_code == 422
    assert (
        await api_client.post(
            f"/api/v1/admin/reviews/{mat_id}/reject",
            headers=admin_headers,
            json={"reason": "    "},
        )
    ).status_code == 422

    # 3. Admin reject with valid reason -> rejected, remains private
    rej_resp = await api_client.post(
        f"/api/v1/admin/reviews/{mat_id}/reject",
        headers=admin_headers,
        json={"reason": "Please add more context to the passage."},
    )
    assert rej_resp.status_code == 200, rej_resp.text
    rej_data = rej_resp.json()
    assert rej_data["review_status"] == "rejected"
    assert rej_data["rejection_reason"] == "Please add more context to the passage."
    assert rej_data["reviewed_by"] == admin["user"]["id"]
    assert rej_data["reviewed_at"] is not None
    assert rej_data["visibility"] == "private"

    # Not visible on public library
    pub_ids = {
        m["id"]
        for m in (await api_client.get("/api/v1/library/materials?page_size=50")).json()["items"]
    }
    assert mat_id not in pub_ids

    # 4. Creator edits rejected material and resubmits -> pending_review & rejection_reason cleared
    edit_rej = await api_client.patch(
        f"/api/v1/my-materials/{mat_id}",
        headers=creator_headers,
        json={"description": "Expanded context per reviewer feedback."},
    )
    assert edit_rej.status_code == 200

    resub_resp = await api_client.post(f"/api/v1/my-materials/{mat_id}/submit-review", headers=creator_headers)
    assert resub_resp.status_code == 200
    assert resub_resp.json()["review_status"] == "pending_review"
    assert resub_resp.json()["rejection_reason"] is None

    # 5. Admin approves with is_official=True -> approved, public, published, is_official=True
    app_resp = await api_client.post(
        f"/api/v1/admin/reviews/{mat_id}/approve",
        headers=admin_headers,
        json={"is_official": True},
    )
    assert app_resp.status_code == 200, app_resp.text
    app_data = app_resp.json()
    assert app_data["review_status"] == "approved"
    assert app_data["visibility"] == "public"
    assert app_data["status"] == "published"
    assert app_data["is_official"] is True
    assert app_data["reviewed_by"] == admin["user"]["id"]
    assert app_data["reviewed_at"] is not None

    # Now visible on public library to anonymous users!
    pub_ids_after = {
        m["id"]
        for m in (await api_client.get("/api/v1/library/materials?page_size=50")).json()["items"]
    }
    assert mat_id in pub_ids_after

    # 6. Editing an approved material via PATCH /my-materials/{id} resets it to draft & private
    edit_approved = await api_client.patch(
        f"/api/v1/my-materials/{mat_id}",
        headers=creator_headers,
        json={"title": "Community Reading: Deep Sea Corals v2"},
    )
    assert edit_approved.status_code == 200
    reset_data = edit_approved.json()
    assert reset_data["review_status"] == "draft"
    assert reset_data["visibility"] == "private"
    assert reset_data["is_official"] is False
    assert reset_data["submitted_at"] is None
    assert reset_data["reviewed_at"] is None
    assert reset_data["reviewed_by"] is None
    assert reset_data["rejection_reason"] is None

    # No longer visible on public library
    pub_ids_reset = {
        m["id"]
        for m in (await api_client.get("/api/v1/library/materials?page_size=50")).json()["items"]
    }
    assert mat_id not in pub_ids_reset
