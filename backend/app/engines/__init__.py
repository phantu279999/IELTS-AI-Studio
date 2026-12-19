"""Pure domain engines for IELTS objective grading, Writing scoring, Speaking scoring, and SM-2 SRS."""

from .answer_engine import (
    QuestionGradeResult,
    QuestionRule,
    SectionGradeResult,
    grade_objective_section,
    grade_question,
    normalize_answer,
    raw_to_band,
)
from .audio_quality import (
    AudioQualityAnalyzer,
    AudioQualityMetrics,
)
from .fallback_provider import FallbackLLMProvider
from .fluency_metrics import (
    FluencyMetrics,
    PauseEvent,
    compute_fluency_metrics,
)
from .gemini_provider import GeminiLLMProvider
from .groq_provider import GroqLLMProvider
from .llm_base import (
    AllLLMProvidersUnavailableError,
    LLMProvider,
    LLMRetryExhaustedError,
    LLMUsageStats,
    MediaPart,
    ProviderTransientError,
)
from .objective_explainer import (
    ObjectiveExplanationEngine,
    ObjectiveExplanationResult,
    WrongAnswerExplanation,
    WrongAnswerExplanationsResponse,
    WrongAnswerInput,
)
from .provider_factory import build_llm_provider, build_stt_provider
from .pronunciation_provider import (
    AzurePronunciationProvider,
    MockPronunciationProvider,
    PronunciationIssue,
    PronunciationProvider,
    PronunciationResult,
)
from .sm2_engine import (
    SM2Rating,
    SM2ReviewResult,
    SM2State,
    review_card,
)
from .speaking_pipeline import (
    SpeakingAnswerInput,
    SpeakingCriterionScore,
    SpeakingEvidenceItem,
    SpeakingQuestionFeedback,
    SpeakingScoringOutput,
    SpeakingScoringPipeline,
    calculate_speaking_overall_band,
)
from .stt_provider import (
    DeepgramSTTProvider,
    GroqSTTProvider,
    MockSTTProvider,
    STTProvider,
    STTResult,
    WhisperSTTProvider,
    WordTimestamp,
)
from .writing_pipeline import (
    CriterionIssue,
    CriterionScore,
    GeminiProvider,
    LLMProvider,
    MockLLMProvider,
    OpenAIProvider,
    PromptRequirements,
    TaskScoringResult,
    WritingScoringOutput,
    WritingScoringPipeline,
    calculate_task_band,
    calculate_writing_overall_band,
    count_words,
    round_ielts_band,
)

__all__ = [
    # Answer Engine (Phase 1)
    "QuestionRule",
    "QuestionGradeResult",
    "SectionGradeResult",
    "normalize_answer",
    "grade_question",
    "raw_to_band",
    "grade_objective_section",
    # Writing Scoring Pipeline (Phase 1)
    "CriterionIssue",
    "CriterionScore",
    "PromptRequirements",
    "TaskScoringResult",
    "WritingScoringOutput",
    "LLMProvider",
    "LLMRetryExhaustedError",
    "ProviderTransientError",
    "AllLLMProvidersUnavailableError",
    "LLMUsageStats",
    "MediaPart",
    "MockLLMProvider",
    "OpenAIProvider",
    "GeminiProvider",
    "GeminiLLMProvider",
    "GroqLLMProvider",
    "FallbackLLMProvider",
    "build_llm_provider",
    "build_stt_provider",
    "ObjectiveExplanationEngine",
    "ObjectiveExplanationResult",
    "WrongAnswerExplanation",
    "WrongAnswerExplanationsResponse",
    "WrongAnswerInput",
    "round_ielts_band",
    "calculate_task_band",
    "calculate_writing_overall_band",
    "count_words",
    "WritingScoringPipeline",
    # SM-2 Engine (Phase 1)
    "SM2Rating",
    "SM2State",
    "SM2ReviewResult",
    "review_card",
    # Speaking Audio Quality (Phase 2)
    "AudioQualityMetrics",
    "AudioQualityAnalyzer",
    # Speaking STT (Phase 2)
    "WordTimestamp",
    "STTResult",
    "STTProvider",
    "MockSTTProvider",
    "GroqSTTProvider",
    "WhisperSTTProvider",
    "DeepgramSTTProvider",
    # Speaking Fluency Metrics (Phase 2)
    "PauseEvent",
    "FluencyMetrics",
    "compute_fluency_metrics",
    # Speaking Pronunciation (Phase 2)
    "PronunciationIssue",
    "PronunciationResult",
    "PronunciationProvider",
    "MockPronunciationProvider",
    "AzurePronunciationProvider",
    # Speaking Pipeline (Phase 2)
    "SpeakingAnswerInput",
    "SpeakingEvidenceItem",
    "SpeakingCriterionScore",
    "SpeakingQuestionFeedback",
    "SpeakingScoringOutput",
    "calculate_speaking_overall_band",
    "SpeakingScoringPipeline",
]
