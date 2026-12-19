# Phase 3: English Exam & Resource Library + Modern Academic Minimalist UI — Contract

## 1. Design System Specification
- **Theme**: Modern Academic Minimalist (Linear / Notion inspired)
- **Colors**:
  - Background: `#F8FAFC` (`bg-slate-50`)
  - Surface/Card: `#FFFFFF` (`bg-white`) with `border-slate-200` (`#E2E8F0`) and subtle `shadow-sm`
  - Primary CTA: Indigo `#4F46E5` (`bg-indigo-600 hover:bg-indigo-700 text-white`)
  - Skill Soft Badges:
    - `reading`: Blue (`bg-blue-50 text-blue-700 border-blue-200`)
    - `listening`: Purple (`bg-purple-50 text-purple-700 border-purple-200`)
    - `writing`: Amber (`bg-amber-50 text-amber-700 border-amber-200`)
    - `speaking`: Emerald (`bg-emerald-50 text-emerald-700 border-emerald-200`)
    - `vocabulary`: Rose (`bg-rose-50 text-rose-700 border-rose-200`)
    - `full_test`: Indigo (`bg-indigo-50 text-indigo-700 border-indigo-200`)
  - Level / CEFR Badges:
    - `A1`, `A2`, `4.0-5.5`: Green (`bg-green-50 text-green-700 border-green-200`)
    - `B1`, `B2`, `6.0-7.0`: Sky (`bg-sky-50 text-sky-700 border-sky-200`)
    - `C1`, `C2`, `7.5+`: Violet (`bg-violet-50 text-violet-700 border-violet-200`)
- **Typography**:
  - UI: `Inter` (`font-sans`, CSS var `--font-inter`)
  - Reading Passage: `Merriweather` (`font-serif`, CSS var `--font-merriweather`) with `leading-8 text-[16px]`
- **Navigation (`AppShell`)**: Collapsible left sidebar (with mobile drawer) containing:
  - `Thư viện đề thi` (`/`)
  - `Từ vựng & Flashcard` (`/vocabulary`)
  - `Lịch sử thi & Tiến độ` (`/history`)
  - `Quản lý tài liệu (Admin)` (`/admin/materials`)

---

## 2. Backend REST API Contract (`/api/v1`)

### 2.1 Extended `ExamTest` Metadata Columns
Add to `exam_tests` table (with sensible defaults so Phase 1 & 2 remain 100% backward-compatible):
- `level`: `String(16)` default `"B2"` (`"A1" | "A2" | "B1" | "B2" | "C1" | "C2"`)
- `band_range`: `String(32)` default `"6.0-7.0"` (`"4.0-5.5" | "6.0-7.0" | "7.5+"`)
- `exam_type`: `String(64)` default `"IELTS Academic"` (`"IELTS Academic" | "IELTS General" | "TOEIC" | "General English"`)
- `topic_tags_json`: `JSON` default `list` (e.g. `["Environment", "Urbanization"]`)
- `status`: `String(16)` default `"published"` (`"draft" | "published"`)
- `popularity_count`: `Integer` default `0`
- `task1_chart_url`: `String(512)` nullable (optional chart image URL for Writing Task 1)

### 2.2 Public Library API (`/api/v1/library`)
- `GET /api/v1/library/materials`
  - Query params:
    - `q: str | None = None` (full-text case-insensitive match on `title`, `description`, `topic_tags`)
    - `skill: str | None = None` (`reading | listening | writing | speaking | full_test`)
    - `level: str | None = None` (`A1 | A2 | B1 | B2 | C1 | C2 | 4.0-5.5 | 6.0-7.0 | 7.5+`)
    - `exam_type: str | None = None` (`IELTS Academic | IELTS General | TOEIC | General English`)
    - `topic: str | None = None`
    - `completion_status: str | None = None` (`not_started | in_progress | completed`)
    - `user_id: str = "demo-user"`
    - `sort: str = "newest"` (`newest | popular | difficulty_asc | difficulty_desc`)
    - `page: int = 1` (ge=1)
    - `page_size: int = 9` (ge=1, le=50)
  - Only returns materials with `status == "published"`.
  - Response `LibraryMaterialsResponse`:
    ```json
    {
      "items": [
        {
          "id": "...",
          "slug": "...",
          "title": "...",
          "description": "...",
          "skill": "reading",
          "test_format": "academic",
          "level": "C1",
          "band_range": "7.5+",
          "exam_type": "IELTS Academic",
          "topic_tags": ["Environment", "Urbanization"],
          "duration_minutes": 20,
          "question_count": 13,
          "status": "published",
          "popularity_count": 142,
          "completion_status": "not_started",
          "latest_session_id": null,
          "latest_band_score": null,
          "created_at": "..."
        }
      ],
      "total": 10,
      "page": 1,
      "page_size": 9,
      "total_pages": 2,
      "facets": {
        "skill": { "reading": 3, "listening": 2, "writing": 2, "speaking": 2 },
        "level": { "A2": 1, "B1": 2, "B2": 3, "C1": 3 },
        "exam_type": { "IELTS Academic": 5, "IELTS General": 2, "TOEIC": 1, "General English": 1 },
        "topic": { "Environment": 2, "Technology": 3, "Education": 2 }
      }
    }
    ```
- `GET /api/v1/library/materials/{material_id}` -> returns full material detail (same rich fields as `TestDetailResponse` + library metadata + speaking questions if `skill == "speaking"`).

### 2.3 Admin Material Management API (`/api/v1/admin/materials`)
- `GET /api/v1/admin/materials?q=&skill=&status=&exam_type=` -> returns list of ALL materials (both `draft` and `published`) as `list[AdminMaterialResponse]`.
- `GET /api/v1/admin/materials/{material_id}` -> returns full editable material payload (`AdminMaterialDetailResponse`).
- `POST /api/v1/admin/materials` (201) -> creates a new `ExamTest` (and if `skill == "speaking"`, also creates `SpeakingTest` + `SpeakingQuestion` rows!). Body: `AdminMaterialUpsertRequest`.
- `PATCH /api/v1/admin/materials/{material_id}` -> updates metadata and/or content (passage, questions, writing prompts, speaking questions, status).
- `POST /api/v1/admin/materials/{material_id}/publish` -> body `{"status": "published" | "draft"}` -> toggles publication status.
- `DELETE /api/v1/admin/materials/{material_id}` -> deletes material (`{"deleted": true, "id": "..."}`).
- `POST /api/v1/admin/materials/import-json` (201) -> accepts a single `AdminMaterialUpsertRequest` OR `{"materials": [...]}` JSON payload to bulk-create materials and returns `{"created_count": N, "items": [...]}`.
- `POST /api/v1/admin/materials/upload-audio` -> multipart `file: UploadFile`, stores via `AudioStorage` under `admin_uploads`, returns `{"audio_url": "/api/v1/speaking/audio/admin_uploads/<filename>", "filename": "..."}`.

---

## 3. Shared Frontend Component & Type Exports (for parallel Frontend workers)

`frontend-web` creates and exports these exact modules so `frontend-admin` can import them cleanly:

### 3.1 `frontend/src/components/ui/` (shadcn/ui primitives)
- `button.tsx`: `export { Button, buttonVariants }` (`variant`: `"default" | "secondary" | "outline" | "ghost" | "destructive"`, `size`: `"default" | "sm" | "lg" | "icon"`)
- `badge.tsx`: `export { Badge, badgeVariants }`
- `card.tsx`: `export { Card, CardHeader, CardTitle, CardDescription, CardContent, CardFooter }`
- `input.tsx`: `export { Input }`
- `textarea.tsx`: `export { Textarea }`
- `switch.tsx`: `export { Switch }` (`checked`, `onCheckedChange`, `disabled`)
- `skeleton.tsx`: `export { Skeleton }`
- `tabs.tsx`: `export { Tabs, TabsList, TabsTrigger, TabsContent }`
- `dialog.tsx`: `export { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter }` (`open`, `onOpenChange`)

### 3.2 `frontend/src/components/Badges.tsx`
Exports:
- `SkillBadge({ skill })`
- `LevelBadge({ level, bandRange })`
- `StatusBadge({ status })`
- `UnofficialEstimateBadge({ compact })`
- `formatBand`, `formatDateTime`

### 3.3 `frontend/src/types/ielts.ts` & `frontend/src/lib/api.ts`
`frontend-web` adds:
- Types: `MaterialSkill` (`"reading" | "listening" | "writing" | "speaking" | "full_test"`), `MaterialStatus` (`"draft" | "published"`), `CompletionStatus` (`"not_started" | "in_progress" | "completed"`), `LibraryMaterialItem`, `LibraryFacets`, `LibraryMaterialsResponse`, `AdminMaterialDetail`, `AdminMaterialUpsertPayload`, `AdminSpeakingQuestionInput`.
- API functions in `frontend/src/lib/api.ts`:
  - `listLibraryMaterials(params: LibraryQueryParams): Promise<LibraryMaterialsResponse>`
  - `getLibraryMaterial(id: string): Promise<AdminMaterialDetail>`
  - `listAdminMaterials(params?: { q?: string; skill?: string; status?: string; exam_type?: string }): Promise<LibraryMaterialItem[]>`
  - `getAdminMaterial(id: string): Promise<AdminMaterialDetail>`
  - `createAdminMaterial(payload: AdminMaterialUpsertPayload): Promise<AdminMaterialDetail>`
  - `updateAdminMaterial(id: string, payload: Partial<AdminMaterialUpsertPayload>): Promise<AdminMaterialDetail>`
  - `toggleMaterialPublish(id: string, status: MaterialStatus): Promise<LibraryMaterialItem>`
  - `deleteAdminMaterial(id: string): Promise<{ deleted: boolean; id: string }>`
  - `importAdminMaterialsJson(payload: AdminMaterialUpsertPayload | { materials: AdminMaterialUpsertPayload[] }): Promise<{ created_count: number; items: LibraryMaterialItem[] }>`
  - `uploadAdminAudio(file: File): Promise<{ audio_url: string; filename: string }>`
