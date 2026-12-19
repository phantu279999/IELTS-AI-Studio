import pytest

from tests.test_speaking_pipeline import make_clean_speech_wav

CEFR_RANK = {"A1": 1, "A2": 2, "B1": 3, "B2": 4, "C1": 5, "C2": 6}


async def _admin_headers(api_client) -> dict[str, str]:
    resp = await api_client.post(
        "/api/v1/auth/login",
        json={"identifier": "admin@ielts.local", "password": "Admin123456!"},
    )
    assert resp.status_code == 200, f"Admin login failed: {resp.text}"
    token = resp.json()["access_token"]
    return {"Authorization": f"Bearer {token}"}


@pytest.mark.asyncio
async def test_library_materials_published_only_and_facets(api_client):
    # Public library returns only published materials
    lib_resp = await api_client.get("/api/v1/library/materials?page=1&page_size=50")
    assert lib_resp.status_code == 200
    lib_data = lib_resp.json()

    items = lib_data["items"]
    assert lib_data["total"] >= 8
    assert len(items) == lib_data["total"]
    assert all(item["status"] == "published" for item in items)

    # Admin list includes both draft and published
    headers = await _admin_headers(api_client)
    admin_resp = await api_client.get("/api/v1/admin/materials", headers=headers)
    assert admin_resp.status_code == 200
    admin_items = admin_resp.json()
    draft_items = [m for m in admin_items if m["status"] == "draft"]
    assert len(draft_items) >= 1
    assert len(admin_items) > lib_data["total"]

    # Facets accurately reflect published materials
    facets = lib_data["facets"]
    assert {"skill", "level", "exam_type", "topic"}.issubset(facets.keys())
    assert sum(facets["skill"].values()) == lib_data["total"]
    assert sum(facets["level"].values()) == lib_data["total"]
    assert sum(facets["exam_type"].values()) == lib_data["total"]
    assert len(facets["topic"]) >= 1


@pytest.mark.asyncio
async def test_library_search_multi_filter_sort_and_pagination(api_client):
    all_items = (await api_client.get("/api/v1/library/materials?page=1&page_size=50")).json()["items"]
    sample = all_items[0]

    # Full-text search by title substring (case-insensitive)
    keyword = sample["title"].split()[0].lower()
    q_resp = await api_client.get(f"/api/v1/library/materials?q={keyword}&page_size=50")
    assert q_resp.status_code == 200
    q_items = q_resp.json()["items"]
    assert any(m["id"] == sample["id"] for m in q_items)

    # Full-text search by topic tag
    if sample["topic_tags"]:
        tag = sample["topic_tags"][0]
        tag_q_resp = await api_client.get(f"/api/v1/library/materials?q={tag}&page_size=50")
        assert tag_q_resp.status_code == 200
        assert any(m["id"] == sample["id"] for m in tag_q_resp.json()["items"])

        # Topic filter
        topic_resp = await api_client.get(f"/api/v1/library/materials?topic={tag}&page_size=50")
        assert topic_resp.status_code == 200
        topic_items = topic_resp.json()["items"]
        assert len(topic_items) >= 1
        assert all(tag.lower() in [t.lower() for t in m["topic_tags"]] for m in topic_items)

    # Combined multi-criteria filtering: skill + level (CEFR) + exam_type
    multi_resp = await api_client.get(
        "/api/v1/library/materials",
        params={
            "skill": sample["skill"],
            "level": sample["level"],
            "exam_type": sample["exam_type"],
            "page_size": 50,
        },
    )
    assert multi_resp.status_code == 200
    multi_items = multi_resp.json()["items"]
    assert len(multi_items) >= 1
    assert all(
        m["skill"] == sample["skill"]
        and m["level"] == sample["level"]
        and m["exam_type"] == sample["exam_type"]
        for m in multi_items
    )

    # Level filter also matches band_range
    band_resp = await api_client.get(
        "/api/v1/library/materials",
        params={"level": sample["band_range"], "page_size": 50},
    )
    assert band_resp.status_code == 200
    assert any(m["id"] == sample["id"] for m in band_resp.json()["items"])

    # Sorting: difficulty_asc & difficulty_desc
    asc_items = (
        await api_client.get("/api/v1/library/materials?sort=difficulty_asc&page_size=50")
    ).json()["items"]
    asc_ranks = [CEFR_RANK.get(m["level"], 0) for m in asc_items]
    assert asc_ranks == sorted(asc_ranks)

    desc_items = (
        await api_client.get("/api/v1/library/materials?sort=difficulty_desc&page_size=50")
    ).json()["items"]
    desc_ranks = [CEFR_RANK.get(m["level"], 0) for m in desc_items]
    assert desc_ranks == sorted(desc_ranks, reverse=True)

    # Sorting: popular
    pop_items = (
        await api_client.get("/api/v1/library/materials?sort=popular&page_size=50")
    ).json()["items"]
    pops = [m["popularity_count"] for m in pop_items]
    assert pops == sorted(pops, reverse=True)

    # Sorting: newest returns 200
    newest_resp = await api_client.get("/api/v1/library/materials?sort=newest&page_size=50")
    assert newest_resp.status_code == 200

    # Pagination
    p1 = (await api_client.get("/api/v1/library/materials?page=1&page_size=3")).json()
    p2 = (await api_client.get("/api/v1/library/materials?page=2&page_size=3")).json()
    assert p1["page"] == 1
    assert p1["page_size"] == 3
    assert len(p1["items"]) == 3
    assert p1["total_pages"] >= 3
    assert {m["id"] for m in p1["items"]}.isdisjoint({m["id"] for m in p2["items"]})


@pytest.mark.asyncio
async def test_library_completion_status_tracking(api_client, auth_headers):
    lib = (
        await api_client.get("/api/v1/library/materials?skill=reading&page_size=50", headers=auth_headers)
    ).json()
    target = lib["items"][0]
    assert target["completion_status"] == "not_started"

    # Start a session -> becomes in_progress
    sess = (
        await api_client.post(
            "/api/v1/sessions",
            headers=auth_headers,
            json={"test_id": target["id"]},
        )
    ).json()

    in_prog = (
        await api_client.get(
            "/api/v1/library/materials?completion_status=in_progress&page_size=50",
            headers=auth_headers,
        )
    ).json()["items"]
    assert any(m["id"] == target["id"] and m["completion_status"] == "in_progress" for m in in_prog)

    # Submit session -> becomes completed with latest_band_score
    submit_resp = await api_client.post(f"/api/v1/sessions/{sess['id']}/submit", headers=auth_headers)
    assert submit_resp.status_code == 200

    completed = (
        await api_client.get(
            "/api/v1/library/materials?completion_status=completed&page_size=50",
            headers=auth_headers,
        )
    ).json()["items"]
    matched = next((m for m in completed if m["id"] == target["id"]), None)
    assert matched is not None
    assert matched["completion_status"] == "completed"
    assert matched["latest_session_id"] == sess["id"]
    assert matched["latest_band_score"] is not None


@pytest.mark.asyncio
async def test_admin_crud_publish_import_audio_and_delete(api_client):
    headers = await _admin_headers(api_client)

    # 1. Create a Reading material (draft)
    create_reading_resp = await api_client.post(
        "/api/v1/admin/materials",
        headers=headers,
        json={
            "title": "Admin Created Reading: Solar Microgrids",
            "description": "Academic passage on decentralized solar grids.",
            "skill": "reading",
            "test_format": "academic",
            "level": "C1",
            "band_range": "7.5+",
            "exam_type": "IELTS Academic",
            "topic_tags": ["Energy", "Technology"],
            "duration_minutes": 20,
            "status": "draft",
            "passage_title": "Solar Microgrids in Rural Communities",
            "passage_content": "Decentralized solar microgrids have transformed rural electrification.",
            "questions": [
                {
                    "id": "q1",
                    "question_number": 1,
                    "question_type": "tfng",
                    "prompt": "Solar microgrids have transformed rural electrification.",
                    "accepted_answers": ["TRUE"],
                    "explanation_en": "Directly stated in sentence 1.",
                    "explanation_vi": "Nêu trực tiếp ở câu 1.",
                }
            ],
        },
    )
    assert create_reading_resp.status_code == 201
    reading_mat = create_reading_resp.json()
    reading_id = reading_mat["id"]
    assert reading_mat["status"] == "draft"

    # Draft should NOT appear in public library
    pub_ids = {
        m["id"]
        for m in (await api_client.get("/api/v1/library/materials?page_size=50")).json()["items"]
    }
    assert reading_id not in pub_ids

    # 2. Create a Speaking material with Part 1, 2, 3 questions
    create_speaking_resp = await api_client.post(
        "/api/v1/admin/materials",
        headers=headers,
        json={
            "title": "Admin Created Speaking: Modern Workplaces",
            "description": "Full 3-part speaking test on remote work.",
            "skill": "speaking",
            "test_format": "academic",
            "level": "B2",
            "band_range": "6.0-7.0",
            "exam_type": "IELTS Academic",
            "topic_tags": ["Work", "Technology"],
            "duration_minutes": 14,
            "status": "published",
            "speaking_questions": [
                {
                    "part": 1,
                    "order_index": 1,
                    "prompt_text": "Do you prefer working from home or in an office?",
                    "prep_seconds": 0,
                    "max_speaking_seconds": 45,
                    "sample_answer": "I generally prefer a hybrid schedule.",
                },
                {
                    "part": 2,
                    "order_index": 2,
                    "prompt_text": "Describe an ideal workplace.",
                    "cue_card_title": "Describe an ideal workplace",
                    "cue_card_bullets": ["Where it is", "What facilities it has", "Why you like it"],
                    "prep_seconds": 60,
                    "max_speaking_seconds": 120,
                    "sample_answer": "My ideal workplace would be a sunlit studio.",
                },
                {
                    "part": 3,
                    "order_index": 3,
                    "prompt_text": "How has remote work changed urban economies?",
                    "prep_seconds": 0,
                    "max_speaking_seconds": 60,
                    "sample_answer": "Remote work has redistributed commuter spending.",
                },
            ],
        },
    )
    assert create_speaking_resp.status_code == 201
    speaking_mat = create_speaking_resp.json()
    speaking_id = speaking_mat["id"]
    assert speaking_mat["skill"] == "speaking"

    # Public detail for speaking material includes speaking_questions
    sp_detail = (await api_client.get(f"/api/v1/library/materials/{speaking_id}")).json()
    assert len(sp_detail.get("speaking_questions", [])) == 3

    # 3. PATCH metadata/content on reading material
    patch_resp = await api_client.patch(
        f"/api/v1/admin/materials/{reading_id}",
        headers=headers,
        json={"title": "Admin Updated Reading: Solar Microgrids v2", "level": "C2"},
    )
    assert patch_resp.status_code == 200
    assert patch_resp.json()["title"] == "Admin Updated Reading: Solar Microgrids v2"
    assert patch_resp.json()["level"] == "C2"

    # 4. Toggle publish draft -> published -> draft
    pub_toggle = await api_client.post(
        f"/api/v1/admin/materials/{reading_id}/publish",
        headers=headers,
        json={"status": "published"},
    )
    assert pub_toggle.status_code == 200
    assert pub_toggle.json()["status"] == "published"

    pub_ids_after = {
        m["id"]
        for m in (await api_client.get("/api/v1/library/materials?page_size=50")).json()["items"]
    }
    assert reading_id in pub_ids_after

    unpub_toggle = await api_client.post(
        f"/api/v1/admin/materials/{reading_id}/publish",
        headers=headers,
        json={"status": "draft"},
    )
    assert unpub_toggle.status_code == 200
    assert unpub_toggle.json()["status"] == "draft"

    pub_ids_unpub = {
        m["id"]
        for m in (await api_client.get("/api/v1/library/materials?page_size=50")).json()["items"]
    }
    assert reading_id not in pub_ids_unpub

    # 5. Bulk JSON import
    import_resp = await api_client.post(
        "/api/v1/admin/materials/import-json",
        headers=headers,
        json={
            "materials": [
                {
                    "title": "Imported Writing: AI in Classrooms",
                    "description": "Writing prompt imported via JSON.",
                    "skill": "writing",
                    "test_format": "academic",
                    "level": "B2",
                    "band_range": "6.0-7.0",
                    "exam_type": "IELTS Academic",
                    "topic_tags": ["Education", "Technology"],
                    "duration_minutes": 60,
                    "status": "published",
                    "task1_prompt": "Summarize the chart showing AI tool adoption.",
                    "task1_min_words": 150,
                    "task2_prompt": "Should AI tutors replace human teachers?",
                    "task2_min_words": 250,
                },
                {
                    "title": "Imported Listening: Campus Orientation",
                    "description": "Listening test imported via JSON.",
                    "skill": "listening",
                    "test_format": "academic",
                    "level": "B1",
                    "band_range": "6.0-7.0",
                    "exam_type": "General English",
                    "topic_tags": ["Education"],
                    "duration_minutes": 15,
                    "status": "draft",
                    "transcript": "Welcome to the university campus orientation.",
                    "questions": [],
                },
            ]
        },
    )
    assert import_resp.status_code == 201
    import_data = import_resp.json()
    assert import_data["created_count"] == 2
    assert len(import_data["items"]) == 2

    # 6. Upload audio via Admin endpoint and verify streamability
    wav_bytes = make_clean_speech_wav(1.5)
    audio_up = await api_client.post(
        "/api/v1/admin/materials/upload-audio",
        headers=headers,
        files={"file": ("listening_track.wav", wav_bytes, "audio/wav")},
    )
    assert audio_up.status_code == 200
    audio_payload = audio_up.json()
    assert audio_payload["audio_url"].startswith("/api/v1/speaking/audio/admin_uploads/")
    assert audio_payload["filename"]

    stream_resp = await api_client.get(audio_payload["audio_url"])
    assert stream_resp.status_code == 200
    assert stream_resp.content == wav_bytes

    # 7. Delete material cleanly
    del_resp = await api_client.delete(f"/api/v1/admin/materials/{reading_id}", headers=headers)
    assert del_resp.status_code == 200
    assert del_resp.json() == {"deleted": True, "id": reading_id}

    gone_resp = await api_client.get(f"/api/v1/admin/materials/{reading_id}", headers=headers)
    assert gone_resp.status_code == 404
