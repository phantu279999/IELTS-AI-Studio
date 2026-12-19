# AI IELTS Mock Test Room & Vocabulary Hub — Architecture & API Contract

## 1. Monorepo Layout & File Ownership

```
ProjectLearnEN/
├── docs/API_CONTRACT.md          # Shared contract (read-only for workers)
├── docker-compose.yml            # Owned by: infra-qa
├── .env.example                  # Owned by: infra-qa
├── backend/
│   ├── Dockerfile                # Owned by: infra-qa
│   ├── requirements.txt          # Owned by: backend-core
│   ├── alembic.ini               # Owned by: backend-core
│   ├── alembic/                  # Owned by: backend-core
│   ├── app/
│   │   ├── __init__.py           # Owned by: backend-core
│   │   ├── main.py               # Owned by: backend-core
│   │   ├── config.py             # Owned by: backend-core
│   │   ├── database.py           # Owned by: backend-core
│   │   ├── redis_client.py       # Owned by: backend-core
│   │   ├── models/               # Owned by: backend-core
│   │   ├── schemas/              # Owned by: backend-core
│   │   ├── state_machine.py      # Owned by: backend-core
│   │   ├── seed.py               # Owned by: backend-core
│   │   ├── routers/              # Owned by: backend-core
│   │   └── engines/              # Owned by: backend-engines
│   │       ├── __init__.py
│   │       ├── answer_engine.py  # Deterministic Listening/Reading grader + band tables
│   │       ├── writing_pipeline.py # LLMProvider, Mock/OpenAI/Gemini, multi-stage pipeline, Python band math
│   │       └── sm2_engine.py     # SM-2 Spaced Repetition engine
│   └── tests/                    # Owned by: infra-qa
│       ├── conftest.py
│       ├── test_answer_engine.py
│       ├── test_writing_pipeline.py
│       ├── test_sm2_engine.py
│       └── test_api_smoke.py
└── frontend/
    ├── Dockerfile                # Owned by: infra-qa
    └── ... (Next.js App Router)  # Owned by: frontend-web
```

---

## 2. Backend Engine Interfaces (`backend/app/engines/`)

`backend-core` imports and calls these exact functions/classes from `backend-engines`:

### 2.1 `app/engines/answer_engine.py`
```python
class QuestionRule(BaseModel):
    question_id: str
    question_number: int
    question_type: str  # "fill_blank" | "mcq" | "tfng" | "matching"
    accepted_answers: list[str]
    case_sensitive: bool = False
    allow_plural: bool = False
    allow_uk_us_spelling: bool = True
    allow_number_word_equiv: bool = True
    max_words: int | None = None
    max_numbers: int | None = None

class QuestionGradeResult(BaseModel):
    question_id: str
    question_number: int
    user_answer: str
    normalized_user_answer: str
    is_correct: bool
    matched_answer: str | None = None
    failure_reason: str | None = None  # e.g. "word_limit_exceeded", "mismatch", "empty"

class SectionGradeResult(BaseModel):
    skill: Literal["listening", "reading"]
    test_format: Literal["academic", "general_training"] = "academic"
    raw_score: int
    total_questions: int
    scaled_raw_40: int
    band_score: float
    is_official: bool = False
    score_label: str = "AI Estimated Band Score"
    details: list[QuestionGradeResult]

def normalize_answer(text: str, case_sensitive: bool = False) -> str: ...
def grade_question(user_answer: str, rule: QuestionRule) -> QuestionGradeResult: ...
def raw_to_band(raw_score_40: int, skill: Literal["listening", "reading"], test_format: Literal["academic", "general_training"] = "academic") -> float: ...
def grade_objective_section(
    answers: dict[str, str],  # question_id -> user_answer
    rules: list[QuestionRule],
    skill: Literal["listening", "reading"],
    test_format: Literal["academic", "general_training"] = "academic",
) -> SectionGradeResult: ...
```

### 2.2 `app/engines/writing_pipeline.py`
```python
class CriterionIssue(BaseModel):
    criterion: Literal["task_achievement", "coherence_cohesion", "lexical_resource", "grammatical_range_accuracy"]
    start_offset: int
    end_offset: int
    original: str
    replacement: str
    explanation_vi: str
    severity: Literal["minor", "moderate", "major"] = "moderate"

class CriterionScore(BaseModel):
    criterion: Literal["task_achievement", "coherence_cohesion", "lexical_resource", "grammatical_range_accuracy"]
    band: float  # 0.0 - 9.0 in 0.5 increments
    summary_vi: str
    strengths: list[str]
    weaknesses: list[str]
    issues: list[CriterionIssue]

class PromptRequirements(BaseModel):
    task_number: Literal[1, 2]
    prompt_type: str
    required_elements: list[str]
    min_words: int
    expected_register: str

class TaskScoringResult(BaseModel):
    task_number: Literal[1, 2]
    word_count: int
    prompt_requirements: PromptRequirements
    criteria: list[CriterionScore]
    task_band: float  # Computed strictly in Python
    minimal_revision: str
    upgraded_revision: str
    consistency_warnings: list[str]
    dropped_hallucinated_issues: int

class WritingScoringOutput(BaseModel):
    task1: TaskScoringResult | None = None
    task2: TaskScoringResult | None = None
    overall_band: float  # Computed strictly in Python: (T1 + 2*T2)/3 rounded to 0.5
    is_official: bool = False
    score_label: str = "AI Estimated Band Score"
    confidence: float  # 0.0 - 1.0
    needs_manual_review: bool = False
    model_version: str
    prompt_version: str
    rubric_version: str
    processing_time_ms: int
    evidence: dict[str, Any]

class LLMProvider(ABC):
    model_version: str
    @abstractmethod
    async def generate_json(self, system_prompt: str, user_prompt: str, schema: type[BaseModel]) -> BaseModel: ...

class MockLLMProvider(LLMProvider): ...
class OpenAIProvider(LLMProvider): ...
class GeminiProvider(LLMProvider): ...

def round_ielts_band(score: float) -> float: ...
def calculate_task_band(criteria_bands: list[float]) -> float: ...
def calculate_writing_overall_band(task1_band: float | None, task2_band: float | None) -> float: ...
def count_words(text: str) -> int: ...

class WritingScoringPipeline:
    def __init__(self, provider: LLMProvider | None = None, rubric_version: str = "ielts-writing-v1", prompt_version: str = "writing-prompt-v1"): ...
    async def score_submission(
        self,
        task1_prompt: str | None = None,
        task1_essay: str | None = None,
        task2_prompt: str | None = None,
        task2_essay: str | None = None,
    ) -> WritingScoringOutput: ...
```

### 2.3 `app/engines/sm2_engine.py`
```python
class SM2Rating(str, Enum):
    AGAIN = "again"
    HARD = "hard"
    GOOD = "good"
    EASY = "easy"

class SM2State(BaseModel):
    repetitions: int = 0
    ease_factor: float = 2.5
    interval_days: int = 0
    next_review_at: datetime

class SM2ReviewResult(BaseModel):
    repetitions: int
    ease_factor: float
    interval_days: int
    next_review_at: datetime
    quality: int

def review_card(
    rating: SM2Rating,
    repetitions: int = 0,
    ease_factor: float = 2.5,
    interval_days: int = 0,
    now: datetime | None = None,
) -> SM2ReviewResult: ...
```

---

## 3. REST API Contract (`/api/v1`)

Base URL: `http://localhost:8000/api/v1` (Frontend uses `NEXT_PUBLIC_API_URL` defaulting to `http://localhost:8000/api/v1`).

### Health
- `GET /api/v1/health` -> `{"status": "ok", "service": "ielts-api"}`

### Tests (Seeded Mock Tests)
- `GET /api/v1/tests` -> list of available tests (`id`, `slug`, `title`, `skill`: `"reading" | "listening" | "writing"`, `test_format`: `"academic" | "general_training"`, `test_version`, `duration_minutes`, `description`, `question_count`)
- `GET /api/v1/tests/{test_id}` -> full test payload:
  - For Reading: `passage_title`, `passage_content`, `questions` (without `accepted_answers` when taking test, or `include_key=true` after submit)
  - For Listening: `audio_url`, `transcript` (hidden until submitted or returned in results), `questions`
  - For Writing: `task1_prompt`, `task1_min_words`, `task2_prompt`, `task2_min_words`

### Exam Sessions & State Machine
States: `CREATED`, `IN_PROGRESS`, `SUBMITTED`, `PREPROCESSING`, `SCORING`, `QUALITY_CHECK`, `COMPLETED`, `NEEDS_RETRY`, `MANUAL_REVIEW`, `FAILED`.

- `POST /api/v1/sessions`
  - Body: `{"test_id": "uuid", "user_id": "demo-user"}`
  - Creates session in `CREATED`, transitions to `IN_PROGRESS` (or returns `CREATED` and `POST /sessions/{id}/start` transitions to `IN_PROGRESS`; to keep frontend simple, `POST /api/v1/sessions` creates & starts immediately if `auto_start: true` default, while also exposing `POST /api/v1/sessions/{id}/start` for explicit state transition!).
  - Response: `ExamSessionResponse` (`id`, `test_id`, `skill`, `test_format`, `status`, `is_locked`, `started_at`, `submitted_at`, `answers`, `writing_task1_text`, `writing_task2_text`, `state_history`)
- `GET /api/v1/sessions` -> list recent sessions
- `GET /api/v1/sessions/{session_id}` -> session detail + test content + latest scoring result (if completed)
- `PATCH /api/v1/sessions/{session_id}/answers` (Auto-save)
  - Body: `{"answers": {"q1": "library"}, "writing_task1_text": "...", "writing_task2_text": "..."}`
  - Fails with 409 if `is_locked == True`.
- `POST /api/v1/sessions/{session_id}/submit`
  - Locks session (`is_locked = True`), transitions `IN_PROGRESS -> SUBMITTED -> PREPROCESSING -> SCORING -> QUALITY_CHECK -> COMPLETED` (or `MANUAL_REVIEW`/`FAILED`), runs Deterministic Answer Engine (for Reading/Listening) or Writing Scoring Pipeline (for Writing), persists `ScoringRun` with all required metadata (`test_version`, `rubric_version`, `model_version`, `prompt_version`, `processing_time_ms`, `confidence`, `evidence`, `is_official: false`, `score_label: "AI Estimated Band Score"`).
  - Response: full `SessionResultResponse` including `session`, `scoring_run`, and `result` payload (for Reading/Listening: question-by-question breakdown + explanation + transcript; for Writing: 3-level WritingScoringOutput).

### Vocabulary Hub & SM-2 Flashcards
- `GET /api/v1/vocabulary/topics` -> list of topics with word count & due count (`[{"topic": "Education", "total_words": 8, "due_count": 8}, ...]`)
- `GET /api/v1/vocabulary/words?topic=&target_band=&due_only=false` -> list of words with user's current SM-2 progress (`id`, `word`, `ipa`, `part_of_speech`, `meaning_vi`, `collocations`, `example_sentence`, `topic`, `target_band`, `progress`: `{repetitions, ease_factor, interval_days, next_review_at}`)
- `POST /api/v1/vocabulary/words/{word_id}/review`
  - Body: `{"rating": "again" | "hard" | "good" | "easy", "user_id": "demo-user"}`
  - Response: updated SM-2 progress (`word_id`, `repetitions`, `ease_factor`, `interval_days`, `next_review_at`, `quality`)
