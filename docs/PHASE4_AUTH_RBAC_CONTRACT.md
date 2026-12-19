# Phase 4: Django-Style Auth, RBAC & User-Owned Materials — Contract

## 1. File Ownership (Zero Conflict)
- **`backend-core`**:
  - `backend/requirements.txt` (add `PyJWT>=2.9.0`, `argon2-cffi>=23.1.0`)
  - `backend/app/config.py`, `.env.example`, `docker-compose.yml`
  - `backend/app/models/entities.py` (`User` model + `owner_id`, `visibility`, `is_official` on `ExamTest`) + `backend/app/models/__init__.py`
  - `backend/app/database.py` (auto-backfill `owner_id`, `visibility`, `is_official` on `exam_tests`)
  - `backend/alembic/versions/0005_auth_and_material_rbac.py`
  - `backend/app/auth/__init__.py`, `backend/app/auth/security.py`, `backend/app/auth/dependencies.py`
  - `backend/app/schemas/auth.py`
  - `backend/app/routers/auth.py`, `backend/app/routers/admin_users.py`
  - `backend/app/seed.py` (seed default dev admin user + mark system tests `visibility="public", is_official=True`)
  - `backend/app/main.py` (register `auth.router`, `admin_users.router`, and `library.my_materials_router`)
  - `scripts/create_superuser.py`
- **`backend-engines`**:
  - `backend/app/schemas/library.py`
  - `backend/app/routers/library.py` (`library` scope filter + `admin_router` with `require_admin` + `my_materials_router` with `get_current_active_user` & strict IDOR checks)
  - `backend/app/routers/sessions.py` (IDOR check on `POST /api/v1/sessions` for private materials + use authenticated `current_user.id` when logged in)
- **`frontend-web`**:
  - `frontend/src/types/ielts.ts`, `frontend/src/lib/api.ts`
  - `frontend/src/contexts/AuthContext.tsx`
  - `frontend/src/components/AdminGuard.tsx`
  - `frontend/src/components/AppShell.tsx`
  - `frontend/src/app/layout.tsx`
  - `frontend/src/app/login/page.tsx`, `frontend/src/app/register/page.tsx`
  - `frontend/src/app/page.tsx` (scope filter: `all | official | mine`)
  - `frontend/src/app/my-materials/page.tsx`
  - `frontend/src/app/admin/users/page.tsx`
  - `frontend/src/app/admin/materials/page.tsx` (wrap in `<AdminGuard>`)
  - `frontend/src/components/admin/MaterialFormModal.tsx` & `JsonImportModal.tsx` (support `mode?: "admin" | "user"`)
- **`infra-qa`**:
  - `backend/tests/test_auth_and_rbac.py`
  - `backend/tests/test_library_api.py` (authenticate as seeded admin for `/api/v1/admin/materials` calls)
  - Install new deps into `backend/.venv`, run full `pytest -v` and `cd frontend && npm run build`.

---

## 2. Database Models & Defaults
### `User` (`users`)
- `id`: `String(36)` PK UUID
- `email`: `String(255)` unique, indexed, not null (stored lowercase)
- `username`: `String(64)` unique, indexed, not null
- `full_name`: `String(255)` default `""`, not null
- `hashed_password`: `String(255)` not null (Argon2)
- `is_active`: `Boolean` default `True`, not null
- `is_staff`: `Boolean` default `False`, not null
- `is_superuser`: `Boolean` default `False`, not null
- `created_at`, `updated_at`: `DateTime(timezone=True)`

### `ExamTest` additions (`exam_tests`)
- `owner_id`: `String(36)` FK `users.id` (`ondelete="SET NULL"`), nullable, indexed
- `visibility`: `String(16)` default `"public"`, not null (`"public" | "private"`)
- `is_official`: `Boolean` default `False`, not null

---

## 3. FastAPI Auth Dependencies (`app/auth/dependencies.py`)
- `get_optional_user(credentials, db) -> User | None`
- `get_current_user(credentials, db) -> User` (401 if missing/invalid token)
- `get_current_active_user(user = Depends(get_current_user)) -> User` (403 if `not user.is_active`)
- `require_admin(user = Depends(get_current_active_user)) -> User` (403 if `not (user.is_staff or user.is_superuser)`)

---

## 4. REST API Contract (`/api/v1`)

### Auth (`/api/v1/auth`)
- `POST /api/v1/auth/register` (201)
  - Body: `{"email": "...", "username": "...", "full_name": "...", "password": "..."}`
  - Response: `{"access_token": "...", "refresh_token": "...", "token_type": "bearer", "user": UserPublic}`
- `POST /api/v1/auth/login` (200)
  - Body: `{"identifier": "email_or_username", "password": "..."}` (also accept `"email"` alias if provided)
  - Rejects `is_active == False` with `403 Forbidden`.
  - Response: `TokenResponse`
- `POST /api/v1/auth/refresh` (200)
  - Body: `{"refresh_token": "..."}`
  - Rejects deactivated user (`403`) or invalid/expired refresh token (`401`).
  - Response: `TokenResponse`
- `GET /api/v1/auth/me` (200, requires `get_current_active_user`) -> `UserPublic`

### Admin Users (`/api/v1/admin/users`, requires `require_admin`)
- `GET /api/v1/admin/users?q=&is_active=&is_staff=` -> `list[UserPublic]`
- `PATCH /api/v1/admin/users/{user_id}`
  - Body: `{"is_active": bool | None, "is_staff": bool | None, "full_name": str | None}`
  - Guard: Cannot deactivate (`is_active=False`) your own account or revoke `is_staff` from a superuser / yourself (`400 Bad Request`).
  - Response: `UserPublic`

### Library & Materials RBAC
- `GET /api/v1/library/materials?scope=all|official|mine&...`:
  - Uses `get_optional_user`.
  - Anonymous: only `visibility == "public"` & `status == "published"`.
  - Logged-in: `official` -> public+published+is_official; `mine` -> `owner_id == current_user.id`; `all` -> (public+published) OR (`owner_id == current_user.id`).
- `/api/v1/admin/materials/*`: ALL endpoints require `require_admin` (`403` for regular users, `401` for anonymous). Supports `visibility` and `is_official`.
- `/api/v1/my-materials/*`: ALL endpoints require `get_current_active_user`:
  - `GET /api/v1/my-materials` -> user's own materials only (`owner_id == current_user.id`)
  - `GET /api/v1/my-materials/{id}` -> IDOR check (`owner_id == current_user.id`, else `403`)
  - `POST /api/v1/my-materials` (201) -> forces `owner_id=current_user.id`, `visibility="private"`, `is_official=False`, `status="published"`
  - `PATCH /api/v1/my-materials/{id}` -> IDOR check (`403`), keeps `visibility="private"`, `is_official=False`
  - `DELETE /api/v1/my-materials/{id}` -> IDOR check (`403`)
  - `POST /api/v1/my-materials/import-json` (201) -> forces `owner_id=current_user.id`, `visibility="private"`, `is_official=False`, `status="published"`
  - `POST /api/v1/my-materials/upload-audio` -> stores audio via `AudioStorage`
