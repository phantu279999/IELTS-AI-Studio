# Phase 6: Per-User Exam History & Flashcard SM-2 Isolation — Contract

## 1. File Ownership (Zero Conflict)
- **`backend-core`**:
  - `backend/app/models/entities.py` (`ExamSession.user_id` FK `users.id` nullable + `UserFlashcardProgress` model) + `backend/app/models/__init__.py`
  - `backend/alembic/versions/0007_user_isolation_and_flashcards.py` (`down_revision = "0006_material_review_workflow"`)
  - `backend/app/routers/sessions.py` (require `get_current_active_user` + IDOR `403` guard; admin allowed for review)
  - `backend/app/routers/speaking.py` (require `get_current_active_user` + IDOR `403` guard on session/mic-check/answers/submit)
  - `backend/app/schemas/me.py`, `backend/app/routers/me.py` (`/api/v1/me/history` & `/api/v1/me/stats`)
  - `backend/app/schemas/library.py` & `backend/app/routers/library.py` (`completion_status` = `None` when anonymous, computed per `current_user.id` when logged in)
  - `backend/app/main.py` (mount `me.router` and `vocabulary.flashcards_router` under `/api/v1`)
- **`backend-engines`**:
  - `backend/app/schemas/vocabulary.py` (add `FlashcardStatsResponse`, `FlashcardTopicStats`, `FlashcardReviewRequest`, `last_rating`)
  - `backend/app/routers/vocabulary.py` (use `UserFlashcardProgress` + `get_optional_user` on public `/vocabulary/topics` & `/vocabulary/words`; require `get_current_active_user` on `POST /vocabulary/words/{id}/review`; add `flashcards_router` at `/flashcards` with `GET /due`, `POST /{vocab_id}/review`, `GET /stats`)
- **`frontend-web`**:
  - `frontend/src/types/ielts.ts`, `frontend/src/lib/api.ts`
  - `frontend/src/app/login/page.tsx` (support `?next=` redirect after login)
  - `frontend/src/app/page.tsx` (redirect unauthenticated `Vào thi ngay` to `/login?next=...`; handle `completion_status: null`)
  - `frontend/src/app/history/page.tsx` (4-skill band summary, band trend chart, filterable personal history via `/me/stats` & `/me/history`)
  - `frontend/src/app/vocabulary/page.tsx` (per-user `Due today` + per-topic mastered progress via `/flashcards/stats`, redirect to `/login?next=/vocabulary` if unauthenticated when starting Flashcards)
- **`infra-qa`**:
  - `backend/tests/conftest.py` (auth helper) + update Phase 1–5 API tests for authenticated session calls
  - `backend/tests/test_user_data_isolation.py`
  - Full `pytest -v` verification.

---

## 2. Database Schema
### `UserFlashcardProgress` (`user_flashcard_progress`)
- `id`: `String(36)` PK UUID
- `user_id`: `String(36)` FK `users.id` (`ondelete="CASCADE"`), not null
- `vocab_id`: `String(36)` FK `vocabulary_words.id` (`ondelete="CASCADE"`), not null
- `ease_factor`: `Float` default `2.5`, not null
- `interval_days`: `Integer` default `0`, not null
- `repetitions`: `Integer` default `0`, not null
- `next_review_at`: `DateTime(timezone=True)`, not null
- `last_reviewed_at`: `DateTime(timezone=True)`, nullable
- `last_rating`: `String(16)`, nullable (`"again" | "hard" | "good" | "easy"`)
- Constraints/Indexes:
  - `UniqueConstraint("user_id", "vocab_id", name="uq_user_flashcard_progress_user_vocab")`
  - `Index("ix_user_flashcard_progress_user_due", "user_id", "next_review_at")`

### `ExamSession.user_id`
- `String(36)` FK `users.id` (`ondelete="SET NULL"`), `index=True`, `nullable=True` (all newly created sessions MUST set `user_id = current_user.id`).

---

## 3. REST API Contract (`/api/v1`)

### Personal History & Stats (`/api/v1/me`, requires `get_current_active_user`)
- `GET /api/v1/me/history?skill=&status=&page=1&page_size=20` ->
  ```json
  {
    "items": [
      {
        "id": "...",
        "test_id": "...",
        "test_title": "...",
        "skill": "reading",
        "test_format": "academic",
        "status": "COMPLETED",
        "is_locked": true,
        "band_score": 7.5,
        "is_official": false,
        "score_label": "AI Estimated Band Score",
        "retry_count": 0,
        "next_retry_at": null,
        "started_at": "...",
        "submitted_at": "...",
        "created_at": "..."
      }
    ],
    "total": 4,
    "page": 1,
    "page_size": 20,
    "total_pages": 1
  }
  ```
- `GET /api/v1/me/stats` ->
  ```json
  {
    "total_sessions": 5,
    "completed_sessions": 4,
    "average_overall_band": 7.0,
    "skill_averages": {
      "reading": 7.5,
      "listening": 6.5,
      "writing": 7.0,
      "speaking": null
    },
    "band_trend": [
      {
        "session_id": "...",
        "skill": "reading",
        "test_title": "...",
        "band_score": 7.5,
        "completed_at": "..."
      }
    ]
  }
  ```

### Flashcards SM-2 (`/api/v1/flashcards`, requires `get_current_active_user`)
- `GET /api/v1/flashcards/due?topic=&target_band=&limit=50` -> `list[VocabularyWordResponse]`
- `POST /api/v1/flashcards/{vocab_id}/review`
  - Body: `{"rating": "again" | "hard" | "good" | "easy"}`
  - Response: `ReviewWordResponse` (`word_id`, `repetitions`, `ease_factor`, `interval_days`, `next_review_at`, `quality`, `last_rating`)
- `GET /api/v1/flashcards/stats` ->
  ```json
  {
    "total_words": 28,
    "studied_count": 5,
    "mastered_count": 2,
    "due_today_count": 25,
    "by_topic": [
      {
        "topic": "Education",
        "total_words": 7,
        "studied_count": 2,
        "mastered_count": 1,
        "due_count": 6
      }
    ]
  }
  ```

### Library (`GET /api/v1/library/materials`)
- Anonymous user: `completion_status` is `null`, `latest_session_id` is `null`, `latest_band_score` is `null`.
- Authenticated user: `completion_status` (`"not_started" | "in_progress" | "completed"`) and `latest_band_score` computed strictly from `current_user.id`'s `ExamSession` rows.
