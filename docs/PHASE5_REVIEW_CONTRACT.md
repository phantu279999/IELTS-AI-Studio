# Phase 5: Material Review Workflow (Submit for Review) — Contract

## 1. File Ownership (Zero Conflict)
- **`backend-core`**:
  - `backend/app/models/entities.py` (add 5 review columns to `ExamTest`)
  - `backend/app/database.py` (auto-backfill the 5 review columns)
  - `backend/alembic/versions/0006_material_review_workflow.py` (`down_revision = "0005_auth_and_material_rbac"`)
  - `backend/app/seed.py` (system seeded tests default to `review_status="approved"`)
  - `backend/app/schemas/library.py` (review fields + `ReviewApproveRequest`, `ReviewRejectRequest`, `AdminReviewsResponse`)
  - `backend/app/routers/library.py` (submit-review, withdraw-review, edit/delete locks on `pending_review`, unpublish-on-edit for `approved`, and `admin_reviews_router`)
  - `backend/app/main.py` (mount `library.admin_reviews_router` under `/api/v1`)
- **`frontend-web`**:
  - `frontend/src/types/ielts.ts`, `frontend/src/lib/api.ts`
  - `frontend/src/components/Badges.tsx` (`ReviewStatusBadge`)
  - `frontend/src/components/AppShell.tsx` (Admin `Duyệt tài liệu` link + pending count badge)
  - `frontend/src/app/my-materials/page.tsx` (status badge, submit/withdraw buttons, disabled edit/delete when pending, rejection alert)
  - `frontend/src/app/admin/reviews/page.tsx` (wrapped in `<AdminGuard>`: pending queue, skill filter, Preview modal, Approve dialog with Official checkbox, Reject dialog with required reason)
- **`infra-qa`**:
  - `backend/tests/test_material_review_workflow.py`
  - Full `pytest -v` verification across Phase 1–5.

---

## 2. Database Columns on `exam_tests`
- `review_status`: `String(24)` default `"draft"`, indexed, not null (`"draft" | "pending_review" | "approved" | "rejected"`)
- `submitted_at`: `DateTime(timezone=True)`, nullable, indexed
- `reviewed_at`: `DateTime(timezone=True)`, nullable
- `reviewed_by`: `String(36)` FK `users.id` (`ondelete="SET NULL"`), nullable
- `rejection_reason`: `Text`, nullable

---

## 3. Review State Machine Rules
- `draft` / `rejected` -> `pending_review`: `POST /api/v1/my-materials/{id}/submit-review`
  - Validates minimum readiness (non-empty title, valid skill, non-empty level, and at least 1 question for reading/listening/full_test, or prompt for writing, or >= 1 speaking question for speaking -> else `422`).
  - Sets `review_status="pending_review"`, `submitted_at=utc_now()`, `rejection_reason=None`.
- `pending_review` -> `draft`: `POST /api/v1/my-materials/{id}/withdraw-review`
  - Sets `review_status="draft"`, `submitted_at=None`.
- `pending_review` -> `approved`: `POST /api/v1/admin/reviews/{id}/approve`
  - Body: `{"is_official": false}` (optional).
  - Sets `review_status="approved"`, `visibility="public"`, `status="published"`, `is_official=payload.is_official`, `reviewed_by=admin.id`, `reviewed_at=utc_now()`, `rejection_reason=None`.
- `pending_review` -> `rejected`: `POST /api/v1/admin/reviews/{id}/reject`
  - Body: `{"reason": "..."}` (REQUIRED non-blank string -> `422` if missing/blank).
  - Sets `review_status="rejected"`, `visibility="private"`, `reviewed_by=admin.id`, `reviewed_at=utc_now()`, `rejection_reason=reason`.
- Edit/Delete lock:
  - `PATCH /api/v1/my-materials/{id}` and `DELETE /api/v1/my-materials/{id}` return `409 Conflict` when `review_status == "pending_review"`.
  - `PATCH /api/v1/my-materials/{id}` when `review_status == "approved"` automatically resets `review_status="draft"`, `visibility="private"`, `is_official=False`, `submitted_at=None`, `reviewed_at=None`, `reviewed_by=None`, `rejection_reason=None`.

---

## 4. REST API Contract (`/api/v1`)
- `POST /api/v1/my-materials/{material_id}/submit-review` -> `LibraryMaterialItem`
- `POST /api/v1/my-materials/{material_id}/withdraw-review` -> `LibraryMaterialItem`
- `GET /api/v1/admin/reviews?skill=&page=1&page_size=20` -> `AdminReviewsResponse`:
  ```json
  {
    "items": [ { ...LibraryMaterialItem, "owner_name": "...", "owner_email": "..." } ],
    "total": 2,
    "page": 1,
    "page_size": 20,
    "total_pages": 1
  }
  ```
- `POST /api/v1/admin/reviews/{material_id}/approve` -> `LibraryMaterialItem`
- `POST /api/v1/admin/reviews/{material_id}/reject` -> `LibraryMaterialItem`
