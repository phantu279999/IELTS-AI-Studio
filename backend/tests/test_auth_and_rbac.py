import pytest


async def _login(api_client, identifier: str, password: str) -> dict:
    resp = await api_client.post(
        "/api/v1/auth/login",
        json={"identifier": identifier, "password": password},
    )
    assert resp.status_code == 200, f"Login failed for {identifier}: {resp.text}"
    return resp.json()


async def _register(api_client, email: str, username: str, password: str = "StrongPass123!", full_name: str = "Test User") -> dict:
    resp = await api_client.post(
        "/api/v1/auth/register",
        json={
            "email": email,
            "username": username,
            "full_name": full_name,
            "password": password,
        },
    )
    assert resp.status_code == 201, f"Register failed for {email}: {resp.text}"
    return resp.json()


def _bearer(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


@pytest.mark.asyncio
async def test_auth_lifecycle_and_deactivated_user_blocked(api_client):
    # 1. Register
    reg = await _register(api_client, "alice@example.com", "alice_dev", "AlicePass123!", "Alice Nguyen")
    assert reg["token_type"] == "bearer"
    assert reg["access_token"]
    assert reg["refresh_token"]
    assert reg["user"]["email"] == "alice@example.com"
    assert reg["user"]["username"] == "alice_dev"
    assert reg["user"]["is_active"] is True
    assert reg["user"]["is_staff"] is False
    assert reg["user"]["is_superuser"] is False

    # 2. Login by email & username
    login_email = await _login(api_client, "alice@example.com", "AlicePass123!")
    assert login_email["user"]["id"] == reg["user"]["id"]

    login_user = await _login(api_client, "alice_dev", "AlicePass123!")
    assert login_user["user"]["id"] == reg["user"]["id"]

    # Wrong password -> 401
    bad_login = await api_client.post(
        "/api/v1/auth/login",
        json={"identifier": "alice@example.com", "password": "WrongPassword!"},
    )
    assert bad_login.status_code == 401

    # 3. GET /api/v1/auth/me
    me_resp = await api_client.get("/api/v1/auth/me", headers=_bearer(login_email["access_token"]))
    assert me_resp.status_code == 200
    assert me_resp.json()["email"] == "alice@example.com"

    # 4. POST /api/v1/auth/refresh -> new tokens work
    refresh_resp = await api_client.post(
        "/api/v1/auth/refresh",
        json={"refresh_token": login_email["refresh_token"]},
    )
    assert refresh_resp.status_code == 200
    refreshed = refresh_resp.json()
    assert refreshed["access_token"]
    assert refreshed["refresh_token"]

    me_after_refresh = await api_client.get("/api/v1/auth/me", headers=_bearer(refreshed["access_token"]))
    assert me_after_refresh.status_code == 200
    assert me_after_refresh.json()["id"] == reg["user"]["id"]

    # 5. Admin deactivates Alice -> blocked on /me, /refresh, and /login (403 Forbidden)
    admin = await _login(api_client, "admin@ielts.local", "Admin123456!")
    deact_resp = await api_client.patch(
        f"/api/v1/admin/users/{reg['user']['id']}",
        headers=_bearer(admin["access_token"]),
        json={"is_active": False},
    )
    assert deact_resp.status_code == 200
    assert deact_resp.json()["is_active"] is False

    assert (
        await api_client.get("/api/v1/auth/me", headers=_bearer(refreshed["access_token"]))
    ).status_code == 403

    assert (
        await api_client.post(
            "/api/v1/auth/refresh",
            json={"refresh_token": refreshed["refresh_token"]},
        )
    ).status_code == 403

    assert (
        await api_client.post(
            "/api/v1/auth/login",
            json={"identifier": "alice@example.com", "password": "AlicePass123!"},
        )
    ).status_code == 403


@pytest.mark.asyncio
async def test_admin_routes_require_admin_privileges(api_client):
    # Anonymous -> 401
    assert (await api_client.get("/api/v1/admin/materials")).status_code == 401
    assert (
        await api_client.post(
            "/api/v1/admin/materials",
            json={"title": "Anon", "skill": "reading"},
        )
    ).status_code == 401
    assert (await api_client.get("/api/v1/admin/users")).status_code == 401
    assert (
        await api_client.patch(
            "/api/v1/admin/users/some-id",
            json={"is_staff": True},
        )
    ).status_code == 401

    # Regular user -> 403
    regular = await _register(api_client, "regular@example.com", "regular_user")
    headers = _bearer(regular["access_token"])

    assert (await api_client.get("/api/v1/admin/materials", headers=headers)).status_code == 403
    assert (
        await api_client.post(
            "/api/v1/admin/materials",
            headers=headers,
            json={"title": "Forbidden", "skill": "reading"},
        )
    ).status_code == 403
    assert (await api_client.get("/api/v1/admin/users", headers=headers)).status_code == 403
    assert (
        await api_client.patch(
            f"/api/v1/admin/users/{regular['user']['id']}",
            headers=headers,
            json={"is_staff": True},
        )
    ).status_code == 403


@pytest.mark.asyncio
async def test_user_private_materials_and_idor_prevention(api_client):
    user_a = await _register(api_client, "user_a@example.com", "user_a", full_name="User A")
    user_b = await _register(api_client, "user_b@example.com", "user_b", full_name="User B")
    headers_a = _bearer(user_a["access_token"])
    headers_b = _bearer(user_b["access_token"])

    # User A creates a private Reading material (even if client tries to sneak visibility/is_official, backend forces private & non-official)
    create_resp = await api_client.post(
        "/api/v1/my-materials",
        headers=headers_a,
        json={
            "title": "User A Private Reading: Quantum Sensors",
            "description": "Personal study passage created by User A.",
            "skill": "reading",
            "test_format": "academic",
            "level": "C1",
            "band_range": "7.5+",
            "exam_type": "IELTS Academic",
            "topic_tags": ["Science"],
            "duration_minutes": 15,
            "passage_title": "Quantum Sensors in Navigation",
            "passage_content": "Quantum sensors can measure tiny gravitational changes with extreme precision.",
            "questions": [
                {
                    "id": "q1",
                    "question_number": 1,
                    "question_type": "tfng",
                    "prompt": "Quantum sensors measure tiny gravitational changes.",
                    "accepted_answers": ["TRUE"],
                    "explanation_en": "Explicitly stated.",
                    "explanation_vi": "Nêu rõ trong bài.",
                }
            ],
        },
    )
    assert create_resp.status_code == 201, create_resp.text
    mat = create_resp.json()
    mat_id = mat["id"]
    assert mat["owner_id"] == user_a["user"]["id"]
    assert mat["visibility"] == "private"
    assert mat["is_official"] is False
    assert mat["status"] == "published"

    # User A sees it in scope=mine and in /my-materials
    mine_a = (
        await api_client.get("/api/v1/library/materials?scope=mine&page_size=50", headers=headers_a)
    ).json()["items"]
    assert any(m["id"] == mat_id for m in mine_a)

    # User A can create and submit an ExamSession on their own private material
    sess_a = await api_client.post(
        "/api/v1/sessions",
        headers=headers_a,
        json={"test_id": mat_id},
    )
    assert sess_a.status_code in (200, 201)
    sess_id = sess_a.json()["id"]

    await api_client.patch(
        f"/api/v1/sessions/{sess_id}/answers",
        headers=headers_a,
        json={"answers": {"q1": "TRUE"}},
    )
    sub_a = await api_client.post(f"/api/v1/sessions/{sess_id}/submit", headers=headers_a)
    assert sub_a.status_code == 200
    assert sub_a.json()["session"]["status"] == "COMPLETED"

    # User B CANNOT see User A's private material in library (all or mine)
    lib_b_all = (
        await api_client.get("/api/v1/library/materials?scope=all&page_size=50", headers=headers_b)
    ).json()["items"]
    assert all(m["id"] != mat_id for m in lib_b_all)

    lib_b_mine = (
        await api_client.get("/api/v1/library/materials?scope=mine&page_size=50", headers=headers_b)
    ).json()["items"]
    assert all(m["id"] != mat_id for m in lib_b_mine)

    # User B IDOR checks on /my-materials/{id} -> 403 Forbidden
    assert (await api_client.get(f"/api/v1/my-materials/{mat_id}", headers=headers_b)).status_code == 403
    assert (
        await api_client.patch(
            f"/api/v1/my-materials/{mat_id}",
            headers=headers_b,
            json={"title": "Hacked Title"},
        )
    ).status_code == 403
    assert (await api_client.delete(f"/api/v1/my-materials/{mat_id}", headers=headers_b)).status_code == 403

    # User B CANNOT read it via /library/materials/{id} -> 403
    assert (await api_client.get(f"/api/v1/library/materials/{mat_id}", headers=headers_b)).status_code == 403

    # User B CANNOT start an exam session on it -> 403
    sess_b = await api_client.post(
        "/api/v1/sessions",
        headers=headers_b,
        json={"test_id": mat_id},
    )
    assert sess_b.status_code == 403


@pytest.mark.asyncio
async def test_admin_powers_staff_promotion_and_self_lockout_guard(api_client):
    admin = await _login(api_client, "admin@ielts.local", "Admin123456!")
    admin_headers = _bearer(admin["access_token"])
    admin_id = admin["user"]["id"]
    assert admin["user"]["is_superuser"] is True
    assert admin["user"]["is_staff"] is True

    # 1. Admin creates a public + official material
    official_resp = await api_client.post(
        "/api/v1/admin/materials",
        headers=admin_headers,
        json={
            "title": "Official IELTS Writing: Urban Green Spaces",
            "description": "Curated official writing practice test.",
            "skill": "writing",
            "test_format": "academic",
            "level": "B2",
            "band_range": "6.0-7.0",
            "exam_type": "IELTS Academic",
            "topic_tags": ["Environment"],
            "duration_minutes": 60,
            "status": "published",
            "visibility": "public",
            "is_official": True,
            "task1_prompt": "Summarize the chart on city park coverage.",
            "task1_min_words": 150,
            "task2_prompt": "Should cities prioritize parks over new housing?",
            "task2_min_words": 250,
        },
    )
    assert official_resp.status_code == 201
    official_mat = official_resp.json()
    assert official_mat["visibility"] == "public"
    assert official_mat["is_official"] is True

    # Visible in scope=official
    off_list = (
        await api_client.get("/api/v1/library/materials?scope=official&page_size=50", headers=admin_headers)
    ).json()["items"]
    assert any(m["id"] == official_mat["id"] for m in off_list)

    # 2. Admin lists & searches users, promotes User A to is_staff=True
    user_a = await _register(api_client, "promote_me@example.com", "promote_me", full_name="Promote Me")
    user_a_id = user_a["user"]["id"]

    users_resp = await api_client.get("/api/v1/admin/users?q=promote_me", headers=admin_headers)
    assert users_resp.status_code == 200
    assert any(u["id"] == user_a_id for u in users_resp.json())

    # Before promotion -> 403 on admin materials
    assert (
        await api_client.get("/api/v1/admin/materials", headers=_bearer(user_a["access_token"]))
    ).status_code == 403

    # Promote to staff
    promote_resp = await api_client.patch(
        f"/api/v1/admin/users/{user_a_id}",
        headers=admin_headers,
        json={"is_staff": True},
    )
    assert promote_resp.status_code == 200
    assert promote_resp.json()["is_staff"] is True

    # After promotion -> 200 on admin materials!
    assert (
        await api_client.get("/api/v1/admin/materials", headers=_bearer(user_a["access_token"]))
    ).status_code == 200

    # 3. Self-lockout & superuser self-demotion guard -> 400 Bad Request
    self_deact = await api_client.patch(
        f"/api/v1/admin/users/{admin_id}",
        headers=admin_headers,
        json={"is_active": False},
    )
    assert self_deact.status_code == 400

    self_demote = await api_client.patch(
        f"/api/v1/admin/users/{admin_id}",
        headers=admin_headers,
        json={"is_staff": False},
    )
    assert self_demote.status_code == 400
