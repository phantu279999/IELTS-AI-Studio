# Phase 2: IELTS Speaking Mock Test Room — Architecture & API Contract

## 1. File Ownership (Phase 2)

- **`backend-core`**:
  - `backend/requirements.txt` (add `python-multipart>=0.0.9`, `numpy>=1.26.0`)
  - `backend/app/config.py` (add `audio_storage_backend`, `audio_storage_dir`, `stt_provider`, `pronunciation_provider`, `asr_confidence_threshold`)
  - `backend/app/models/entities.py` (add `SpeakingTest`, `SpeakingQuestion`, `SpeakingAnswer`)
  - `backend/alembic/versions/0002_speaking_schema.py`
  - `backend/app/storage/__init__.py`, `backend/app/storage/audio_storage.py` (`AudioStorage`, `LocalDiskAudioStorage`, `S3AudioStorage`)
  - `backend/app/schemas/speaking.py`
  - `backend/app/routers/speaking.py` (mounted in `app/main.py` under `/api/v1`)
  - `backend/app/seed.py` (seed 1 complete Speaking test: Part 1 = 4Q, Part 2 = 1 Cue Card + 1 follow-up, Part 3 = 4Q)
- **`backend-engines`**:
  - `backend/app/engines/audio_quality.py`
  - `backend/app/engines/stt_provider.py`
  - `backend/app/engines/fluency_metrics.py`
  - `backend/app/engines/pronunciation_provider.py`
  - `backend/app/engines/speaking_pipeline.py`
  - `backend/app/engines/__init__.py` (re-export Phase 2 symbols alongside Phase 1)
- **`frontend-web`**:
  - `frontend/src/types/ielts.ts` (add Speaking types; update `TestSkill` to include `"speaking"`)
  - `frontend/src/lib/api.ts` (add Speaking API helpers)
  - `frontend/src/app/page.tsx` (enable Speaking card on Dashboard)
  - `frontend/src/app/exam/speaking/[sessionId]/page.tsx`
  - `frontend/src/components/speaking/` (`MicCheckPanel.tsx`, `SpeakingExamRoom.tsx`, `SpeakingResultsView.tsx`, `InteractiveTranscriptPlayer.tsx`)
- **`infra-qa`**:
  - `backend/tests/test_speaking_fluency.py`
  - `backend/tests/test_speaking_pipeline.py`
  - `backend/tests/test_speaking_api.py`
  - `docker-compose.yml` & `.env.example` updates for audio storage & STT/Pronunciation env vars
  - Full verification: `pytest -v` (Phase 1 + Phase 2), `npm run build`, `docker compose config`

---

## 2. Backend Engine Interfaces (`backend/app/engines/`)

### 2.1 `app/engines/audio_quality.py`
```python
class AudioQualityMetrics(BaseModel):
    duration_sec: float
    sample_rate: int
    snr_db: float
    clipping_ratio: float
    rms_db: float
    speech_ratio: float
    dropout_count: int
    dropout_segments_ms: list[dict[str, int]]  # [{"start_ms": ..., "end_ms": ...}]
    is_acceptable: bool
    insufficient_audio_quality: bool
    warnings: list[str]

class AudioQualityAnalyzer:
    def __init__(
        self,
        min_snr_db: float = 6.0,
        max_clipping_ratio: float = 0.15,
        min_speech_ratio: float = 0.12,
        min_duration_sec: float = 0.5,
    ): ...
    def analyze(self, audio_bytes: bytes, mime_type: str = "audio/wav") -> AudioQualityMetrics: ...
```

### 2.2 `app/engines/stt_provider.py`
```python
class WordTimestamp(BaseModel):
    word: str
    start_ms: int
    end_ms: int
    confidence: float  # 0.0 - 1.0

class STTResult(BaseModel):
    raw_transcript: str
    punctuated_transcript: str
    words: list[WordTimestamp]
    avg_confidence: float
    duration_ms: int
    provider_version: str

class STTProvider(ABC):
    provider_version: str
    @abstractmethod
    async def transcribe(self, audio_bytes: bytes, mime_type: str = "audio/wav", prompt_hint: str | None = None) -> STTResult: ...

class MockSTTProvider(STTProvider): ...
class WhisperSTTProvider(STTProvider): ...
class DeepgramSTTProvider(STTProvider): ...
```

### 2.3 `app/engines/fluency_metrics.py`
```python
class PauseEvent(BaseModel):
    start_ms: int
    end_ms: int
    duration_ms: int

class FluencyMetrics(BaseModel):
    word_count: int
    total_duration_sec: float
    speaking_time_sec: float
    speech_rate_wpm: float
    articulation_rate_wpm: float
    phonation_ratio: float
    pauses_over_0_5s: int
    pauses_over_1_0s: int
    pauses_over_2_0s: int
    pause_events: list[PauseEvent]
    mean_length_of_run: float
    filler_word_count: int
    filler_words_found: dict[str, int]

def compute_fluency_metrics(
    words: list[WordTimestamp],
    total_duration_ms: int | None = None,
) -> FluencyMetrics: ...
```

### 2.4 `app/engines/pronunciation_provider.py`
```python
class PronunciationIssue(BaseModel):
    word: str
    start_ms: int
    end_ms: int
    expected_ipa: str
    observed_issue: str
    severity: Literal["minor", "moderate", "major"]
    confidence: float
    suggestion_vi: str

class PronunciationResult(BaseModel):
    issues: list[PronunciationIssue]
    overall_accuracy_score: float
    provider_version: str

class PronunciationProvider(ABC):
    provider_version: str
    @abstractmethod
    async def assess(
        self,
        audio_bytes: bytes,
        stt_result: STTResult,
        mime_type: str = "audio/wav",
    ) -> PronunciationResult: ...

class MockPronunciationProvider(PronunciationProvider): ...
class AzurePronunciationProvider(PronunciationProvider): ...
```

### 2.5 `app/engines/speaking_pipeline.py`
```python
class SpeakingAnswerInput(BaseModel):
    answer_id: str
    question_id: str
    part: Literal[1, 2, 3]
    prompt_text: str
    sample_answer: str = ""
    audio_url: str = ""
    audio_bytes: bytes
    mime_type: str = "audio/wav"

class SpeakingEvidenceItem(BaseModel):
    answer_id: str
    text: str
    start_ms: int
    end_ms: int
    label: Literal["strength", "improvement"]
    criterion: Literal["fluency_coherence", "lexical_resource", "grammatical_range_accuracy", "pronunciation"]
    explanation_vi: str

class SpeakingCriterionScore(BaseModel):
    criterion: Literal["fluency_coherence", "lexical_resource", "grammatical_range_accuracy", "pronunciation"]
    band: float | None
    status: Literal["scored", "insufficient_audio_quality"] = "scored"
    confidence: float
    summary_vi: str
    strengths: list[str]
    weaknesses: list[str]
    evidence: list[SpeakingEvidenceItem]

class SpeakingQuestionFeedback(BaseModel):
    answer_id: str
    question_id: str
    part: Literal[1, 2, 3]
    prompt_text: str
    audio_url: str
    raw_transcript: str
    punctuated_transcript: str
    words: list[WordTimestamp]
    audio_quality: AudioQualityMetrics
    fluency_metrics: FluencyMetrics
    pronunciation_issues: list[PronunciationIssue]
    strengths: list[SpeakingEvidenceItem]
    improvements: list[SpeakingEvidenceItem]
    upgraded_answer: str
    sample_answer: str

class SpeakingScoringOutput(BaseModel):
    overall_band: float | None
    criteria: list[SpeakingCriterionScore]
    question_feedbacks: list[SpeakingQuestionFeedback]
    is_official: bool = False
    score_label: str = "AI Estimated Band Score"
    confidence: float
    requires_human_review: bool = False
    insufficient_audio_quality: bool = False
    avg_asr_confidence: float
    guardrails_triggered: list[str]
    dropped_hallucinated_evidence: int = 0
    model_version: str
    prompt_version: str
    rubric_version: str
    processing_time_ms: int
    evidence: dict[str, Any]

def calculate_speaking_overall_band(criteria_bands: list[float]) -> float: ...

class SpeakingScoringPipeline:
    def __init__(
        self,
        llm_provider: LLMProvider | None = None,
        stt_provider: STTProvider | None = None,
        pronunciation_provider: PronunciationProvider | None = None,
        audio_analyzer: AudioQualityAnalyzer | None = None,
        asr_confidence_threshold: float = 0.75,
        rubric_version: str = "ielts-speaking-v1",
        prompt_version: str = "speaking-prompt-v1",
    ): ...
    async def run(self, answers: list[SpeakingAnswerInput]) -> SpeakingScoringOutput: ...
```

---

## 3. REST API Contract (`/api/v1/speaking`)

- `GET /api/v1/tests` includes the seeded Speaking test (`skill="speaking"`, `question_count=10`: Part 1: 4, Part 2: 2 [cue card + follow-up], Part 3: 4).
- `POST /api/v1/sessions` works identically for Speaking tests (creates `ExamSession` with `skill="speaking"`).
- `GET /api/v1/speaking/sessions/{session_id}` -> returns:
  ```json
  {
    "session": { ...ExamSessionResponse },
    "speaking_test": {
      "id": "...",
      "exam_test_id": "...",
      "title": "...",
      "topic_theme": "...",
      "instructions": "...",
      "questions": [
        {
          "id": "...",
          "part": 1,
          "order_index": 1,
          "prompt_text": "...",
          "cue_card_title": null,
          "cue_card_bullets": [],
          "prep_seconds": 0,
          "max_speaking_seconds": 45,
          "is_follow_up": false
        }
      ]
    },
    "answers": [
      {
        "id": "...",
        "session_id": "...",
        "question_id": "...",
        "part": 1,
        "audio_url": "/api/v1/speaking/audio/{session_id}/{filename}",
        "started_at": "...",
        "ended_at": "...",
        "prep_duration_sec": 0,
        "speaking_duration_sec": 24.5,
        "replay_count": 0,
        "disconnect_events": []
      }
    ],
    "scoring_run": null,
    "result": null
  }
  ```
- `POST /api/v1/speaking/sessions/{session_id}/mic-check` (multipart `file: UploadFile`) -> returns `AudioQualityMetrics`.
- `POST /api/v1/speaking/sessions/{session_id}/answers` (multipart/form-data: `file: UploadFile`, `question_id: str`, `part: int`, `started_at: str | None`, `ended_at: str | None`, `prep_duration_sec: float = 0`, `speaking_duration_sec: float = 0`, `replay_count: int = 0`, `disconnect_events: str = "[]"`) -> saves audio via `AudioStorage`, persists `SpeakingAnswer`, returns `SpeakingAnswerResponse`. Fails with 409 if `session.is_locked`.
- `GET /api/v1/speaking/audio/{session_id}/{filename}` -> serves audio bytes with `Accept-Ranges: bytes` and appropriate `Content-Type`.
- `POST /api/v1/speaking/sessions/{session_id}/submit?sync=false`:
  - Locks session, transitions `IN_PROGRESS -> SUBMITTED -> PREPROCESSING`.
  - When `sync=true`: runs pipeline inline and returns completed `SpeakingSessionDetailResponse` (status `COMPLETED` or `MANUAL_REVIEW`).
  - When `sync=false` (default): schedules FastAPI `BackgroundTasks` worker to run `PREPROCESSING -> SCORING -> QUALITY_CHECK -> COMPLETED|MANUAL_REVIEW|FAILED` and returns `202` / `200` with current session (`status="PREPROCESSING"`), which the frontend polls via `GET /api/v1/speaking/sessions/{session_id}`.
