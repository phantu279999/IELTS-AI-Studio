export type TestSkill = "reading" | "listening" | "writing" | "speaking";
export type TestFormat = "academic" | "general_training";
export type QuestionType = "fill_blank" | "mcq" | "tfng" | "matching";

export type SessionStatus =
  | "CREATED"
  | "IN_PROGRESS"
  | "SUBMITTED"
  | "PREPROCESSING"
  | "SCORING"
  | "QUALITY_CHECK"
  | "COMPLETED"
  | "NEEDS_RETRY"
  | "MANUAL_REVIEW"
  | "FAILED";

export interface TestSummary {
  id: string;
  slug: string;
  title: string;
  skill: TestSkill;
  test_format: TestFormat;
  test_version: string;
  duration_minutes: number;
  description: string;
  question_count: number;
}

export interface QuestionItem {
  id: string;
  question_id?: string;
  question_number: number;
  question_type: QuestionType;
  prompt: string;
  section?: string | null;
  instruction?: string | null;
  options?: string[] | null;
  max_words?: number | null;
  max_numbers?: number | null;
  accepted_answers?: string[] | null;
  explanation?: string | null;
  explanation_en?: string | null;
  explanation_vi?: string | null;
}

export interface TestDetail extends TestSummary {
  passage_title?: string | null;
  passage_content?: string | null;
  audio_url?: string | null;
  transcript?: string | null;
  questions?: QuestionItem[];
  task1_chart_url?: string | null;
  task1_charts?: string[] | null;
  task1_chart_type?: string | null;
  task1_prompt?: string | null;
  task1_min_words?: number | null;
  task2_prompt?: string | null;
  task2_min_words?: number | null;
}

export interface StateHistoryEntry {
  state?: string;
  status?: string;
  from_state?: string;
  to_state?: string;
  timestamp?: string;
  at?: string;
  reason?: string;
}

export interface ExamSession {
  deadline?:string|null;
  server_now?:string;
  mode?:"exam"|"learn"|"practice";
  id: string;
  test_id: string;
  user_id?: string;
  skill: TestSkill;
  test_format: TestFormat;
  test_title?: string | null;
  status: SessionStatus;
  is_locked: boolean;
  started_at?: string | null;
  submitted_at?: string | null;
  created_at?: string | null;
  answers: Record<string, string>;
  writing_task1_text?: string | null;
  writing_task2_text?: string | null;
  state_history?: StateHistoryEntry[];
  band_score?: number | null;
  overall_band?: number | null;
  is_official?: boolean;
  score_label?: string | null;
}

export interface QuestionGradeResult {
  source_quote?:string;ai_passage_quote?:string;question_type?:string;ai_error_category?:string;ai_explanation_vi?:string;
  question_id: string;
  question_number: number;
  user_answer: string;
  normalized_user_answer: string;
  is_correct: boolean;
  matched_answer?: string | null;
  failure_reason?: string | null;
  accepted_answers?: string[] | null;
  explanation?: string | null;
  explanation_en?: string | null;
  explanation_vi?: string | null;
  prompt?: string | null;
}

export interface SectionGradeResult {
  skill: "listening" | "reading";
  test_format: TestFormat;
  raw_score: number;
  total_questions: number;
  scaled_raw_40: number;
  band_score: number;
  is_official: boolean;
  score_label: string;
  details: QuestionGradeResult[];
  transcript?: string | null;
}

export type CriterionKey =
  | "task_achievement"
  | "coherence_cohesion"
  | "lexical_resource"
  | "grammatical_range_accuracy";

export interface CriterionIssue {
  category?: string;
  criterion: CriterionKey;
  start_offset: number;
  end_offset: number;
  original: string;
  replacement: string;
  explanation_vi: string;
  severity: "minor" | "moderate" | "major";
}

export interface CriterionScore {
  dimensions?: {name:string;level:number;reason_vi:string;quote:string}[];
  criterion: CriterionKey;
  band: number;
  summary_vi: string;
  strengths: string[];
  weaknesses: string[];
  issues: CriterionIssue[];
}

export interface PromptRequirements {
  checks?: {status:"met"|"partial"|"missing"|"unverified";quote:string;suggestion_vi:string}[];
  task_number: 1 | 2;
  prompt_type: string;
  required_elements: string[];
  min_words: number;
  expected_register: string;
}

export interface TaskScoringResult {
  visual_status?: "none"|"checked"|"review"|"unavailable";
  visual_checks?: {figure:number;verdict:"supported"|"mismatch"|"missing"|"uncertain";quote:string;evidence_vi:string}[];
  question?: string;
  task_number: 1 | 2;
  word_count: number;
  prompt_requirements: PromptRequirements;
  criteria: CriterionScore[];
  task_band: number;
  minimal_revision: string;
  upgraded_revision: string;
  consistency_warnings: string[];
  dropped_hallucinated_issues: number;
}

export interface WritingScoringOutput {
  task1?: TaskScoringResult | null;
  task2?: TaskScoringResult | null;
  overall_band: number;
  is_official: boolean;
  score_label: string;
  confidence: number;
  needs_manual_review: boolean;
  model_version: string;
  prompt_version: string;
  rubric_version: string;
  processing_time_ms: number;
  evidence: Record<string, unknown>;
}

export interface ScoringRun {
  id?: string;
  session_id?: string;
  test_version?: string;
  rubric_version?: string;
  model_version?: string;
  prompt_version?: string;
  processing_time_ms?: number;
  confidence?: number;
  band_score?: number;
  overall_band?: number;
  is_official?: boolean;
  score_label?: string;
  evidence?: Record<string, unknown>;
  result_payload?: SectionGradeResult | WritingScoringOutput;
  created_at?: string;
}

export interface SessionDetailResponse {
  session: ExamSession;
  test: TestDetail;
  scoring_run?: ScoringRun | null;
  result?: SectionGradeResult | WritingScoringOutput | null;
}

export interface SessionSubmitResponse {
  session: ExamSession;
  scoring_run?: ScoringRun | null;
  result: SectionGradeResult | WritingScoringOutput;
  test?: TestDetail | null;
}

export type SM2Rating = "again" | "hard" | "good" | "easy";

export interface SM2Progress {
  repetitions: number;
  ease_factor: number;
  interval_days: number;
  next_review_at?: string | null;
  last_reviewed_at?: string | null;
  last_rating?: SM2Rating | string | null;
}

export interface VocabularyTopicSummary {
  topic: string;
  total_words: number;
  due_count: number;
}

export interface VocabularyWord {
  id: string;
  word: string;
  ipa: string;
  part_of_speech: string;
  meaning_vi: string;
  collocations: string[];
  example_sentence: string;
  topic: string;
  target_band: string | number;
  is_due?: boolean;
  progress: SM2Progress;
}

export interface VocabularyReviewResponse {
  word_id: string;
  repetitions: number;
  ease_factor: number;
  interval_days: number;
  next_review_at: string;
  quality: number;
  last_rating?: SM2Rating | string | null;
}

/* ===========================
 * Phase 2: IELTS Speaking
 * =========================== */

export interface AudioQualityMetrics {
  duration_sec: number;
  sample_rate: number;
  snr_db: number;
  clipping_ratio: number;
  rms_db: number;
  speech_ratio: number;
  dropout_count: number;
  dropout_segments_ms: Array<{ start_ms: number; end_ms: number }>;
  is_acceptable: boolean;
  insufficient_audio_quality: boolean;
  warnings: string[];
}

export interface WordTimestamp {
  word: string;
  start_ms: number;
  end_ms: number;
  confidence: number;
}

export interface PauseEvent {
  start_ms: number;
  end_ms: number;
  duration_ms: number;
}

export interface FluencyMetrics {
  word_count: number;
  total_duration_sec: number;
  speaking_time_sec: number;
  speech_rate_wpm: number;
  articulation_rate_wpm: number;
  phonation_ratio: number;
  pauses_over_0_5s: number;
  pauses_over_1_0s: number;
  pauses_over_2_0s: number;
  pause_events: PauseEvent[];
  mean_length_of_run: number;
  filler_word_count: number;
  filler_words_found: Record<string, number>;
}

export interface PronunciationIssue {
  word: string;
  start_ms: number;
  end_ms: number;
  expected_ipa: string;
  observed_issue: string;
  severity: "minor" | "moderate" | "major";
  confidence: number;
  suggestion_vi: string;
}

export type SpeakingCriterionKey =
  | "fluency_coherence"
  | "lexical_resource"
  | "grammatical_range_accuracy"
  | "pronunciation";

export interface SpeakingEvidenceItem {
  answer_id: string;
  text: string;
  start_ms: number;
  end_ms: number;
  label: "strength" | "improvement";
  criterion: SpeakingCriterionKey;
  explanation_vi: string;
}

export interface SpeakingCriterionScore {
  criterion: SpeakingCriterionKey;
  band: number | null;
  status: "scored" | "insufficient_audio_quality";
  confidence: number;
  summary_vi: string;
  strengths: string[];
  weaknesses: string[];
  evidence: SpeakingEvidenceItem[];
}

export interface SpeakingQuestionFeedback {
  answer_id: string;
  question_id: string;
  part: 1 | 2 | 3;
  prompt_text: string;
  audio_url: string;
  raw_transcript: string;
  punctuated_transcript: string;
  words: WordTimestamp[];
  audio_quality: AudioQualityMetrics;
  fluency_metrics: FluencyMetrics;
  pronunciation_issues: PronunciationIssue[];
  strengths: SpeakingEvidenceItem[];
  improvements: SpeakingEvidenceItem[];
  upgraded_answer: string;
  sample_answer: string;
}

export interface SpeakingScoringOutput {
  overall_band: number | null;
  criteria: SpeakingCriterionScore[];
  question_feedbacks: SpeakingQuestionFeedback[];
  is_official: boolean;
  score_label: string;
  confidence: number;
  requires_human_review: boolean;
  insufficient_audio_quality: boolean;
  avg_asr_confidence: number;
  guardrails_triggered: string[];
  dropped_hallucinated_evidence: number;
  model_version: string;
  prompt_version: string;
  rubric_version: string;
  processing_time_ms: number;
  evidence: Record<string, unknown>;
}

export interface SpeakingQuestion {
  id: string;
  part: 1 | 2 | 3;
  order_index: number;
  prompt_text: string;
  cue_card_title?: string | null;
  cue_card_bullets: string[];
  prep_seconds: number;
  max_speaking_seconds: number;
  is_follow_up: boolean;
}

export interface SpeakingTestDetail {
  id: string;
  exam_test_id: string;
  title: string;
  topic_theme: string;
  instructions: string;
  questions: SpeakingQuestion[];
}

export interface SpeakingDisconnectEvent {
  type: "offline" | "online" | "track_muted" | "track_ended";
  timestamp: string;
}

export interface SpeakingAnswerRecord {
  id: string;
  session_id: string;
  question_id: string;
  part: 1 | 2 | 3;
  audio_url: string;
  started_at?: string | null;
  ended_at?: string | null;
  prep_duration_sec: number;
  speaking_duration_sec: number;
  replay_count: number;
  disconnect_events: SpeakingDisconnectEvent[];
}

export interface SpeakingSessionDetailResponse {
  session: ExamSession;
  speaking_test: SpeakingTestDetail;
  answers: SpeakingAnswerRecord[];
  scoring_run?: ScoringRun | null;
  result?: SpeakingScoringOutput | null;
}

/* ===========================
 * Phase 3: Library & Admin
 * =========================== */

export type MaterialSkill =
  | "reading"
  | "listening"
  | "writing"
  | "speaking"
  | "full_test";

export type MaterialStatus = "draft" | "published";

export type CompletionStatus = "not_started" | "in_progress" | "completed";

export type LibrarySortOption =
  | "newest"
  | "popular"
  | "difficulty_asc"
  | "difficulty_desc";

export type LibraryScope = "all" | "official" | "mine";
export type MaterialVisibility = "public" | "private";
export type ReviewStatus = "draft" | "pending_review" | "approved" | "rejected";

export interface UserPublic {
  id: string;
  email: string;
  username: string;
  full_name: string;
  is_active: boolean;
  is_staff: boolean;
  is_superuser: boolean;
  created_at?: string | null;
  updated_at?: string | null;
}

export interface AuthTokensResponse {
  access_token: string;
  refresh_token: string;
  token_type: string;
  user: UserPublic;
}

export interface AdminUserUpdatePayload {
  is_active?: boolean;
  is_staff?: boolean;
  full_name?: string;
}

export interface LibraryMaterialItem {
  id: string;
  slug: string;
  title: string;
  description: string;
  skill: MaterialSkill;
  test_format: TestFormat;
  level: string;
  band_range: string;
  exam_type: string;
  topic_tags: string[];
  duration_minutes: number;
  question_count: number;
  status: MaterialStatus;
  popularity_count: number;
  completion_status: CompletionStatus | null;
  latest_session_id?: string | null;
  latest_band_score?: number | null;
  owner_id?: string | null;
  visibility?: MaterialVisibility;
  is_official?: boolean;
  review_status?: ReviewStatus;
  submitted_at?: string | null;
  reviewed_at?: string | null;
  reviewed_by?: string | null;
  rejection_reason?: string | null;
  owner_name?: string | null;
  owner_email?: string | null;
  created_at?: string | null;
}

export interface AdminReviewsResponse {
  items: LibraryMaterialItem[];
  total: number;
  page: number;
  page_size: number;
  total_pages: number;
}

/* ===========================
 * Phase 6: Personal History, Stats & Flashcards
 * =========================== */

export interface MeHistoryItem {
  id: string;
  test_id: string;
  test_title: string;
  skill: TestSkill;
  test_format: TestFormat;
  status: SessionStatus;
  is_locked: boolean;
  band_score: number | null;
  is_official: boolean;
  score_label: string;
  retry_count: number;
  next_retry_at?: string | null;
  started_at?: string | null;
  submitted_at?: string | null;
  created_at: string;
}

export interface MeHistoryResponse {
  items: MeHistoryItem[];
  total: number;
  page: number;
  page_size: number;
  total_pages: number;
}

export interface MeSkillAverages {
  reading: number | null;
  listening: number | null;
  writing: number | null;
  speaking: number | null;
}

export interface MeBandTrendPoint {
  session_id: string;
  skill: TestSkill;
  test_title: string;
  band_score: number;
  completed_at: string;
}

export interface MeStatsResponse {
  total_sessions: number;
  completed_sessions: number;
  average_overall_band: number | null;
  skill_averages: MeSkillAverages;
  band_trend: MeBandTrendPoint[];
}

export interface FlashcardTopicStats {
  topic: string;
  total_words: number;
  studied_count: number;
  mastered_count: number;
  due_count: number;
}

export interface FlashcardStatsResponse {
  total_words: number;
  studied_count: number;
  mastered_count: number;
  due_today_count: number;
  by_topic: FlashcardTopicStats[];
}

export interface LibraryFacets {
  skill: Record<string, number>;
  level: Record<string, number>;
  exam_type: Record<string, number>;
  topic: Record<string, number>;
}

export interface LibraryMaterialsResponse {
  items: LibraryMaterialItem[];
  total: number;
  page: number;
  page_size: number;
  total_pages: number;
  facets: LibraryFacets;
}

export interface LibraryQueryParams {
  q?: string;
  skill?: string;
  level?: string;
  exam_type?: string;
  topic?: string;
  completion_status?: string;
  scope?: LibraryScope;
  user_id?: string;
  sort?: LibrarySortOption | string;
  page?: number;
  page_size?: number;
}

export interface AdminSpeakingQuestionInput {
  id?: string;
  part: 1 | 2 | 3;
  order_index: number;
  prompt_text: string;
  cue_card_title?: string | null;
  cue_card_bullets?: string[];
  prep_seconds?: number;
  max_speaking_seconds?: number;
  is_follow_up?: boolean;
  sample_answer?: string | null;
}

export interface AdminMaterialDetail extends LibraryMaterialItem {
  test_version?: string;
  passage_title?: string | null;
  passage_content?: string | null;
  audio_url?: string | null;
  transcript?: string | null;
  task1_prompt?: string | null;
  task1_min_words?: number | null;
  task1_chart_url?: string | null;
  task1_charts?: string[] | null;
  task1_chart_type?: string | null;
  task2_prompt?: string | null;
  task2_min_words?: number | null;
  questions?: QuestionItem[];
  speaking_topic_theme?: string | null;
  speaking_instructions?: string | null;
  speaking_questions?: AdminSpeakingQuestionInput[];
}

export interface AdminMaterialUpsertPayload {
  title: string;
  slug?: string;
  description?: string;
  skill: MaterialSkill;
  test_format?: TestFormat;
  test_version?: string;
  level?: string;
  band_range?: string;
  exam_type?: string;
  topic_tags?: string[];
  duration_minutes?: number;
  status?: MaterialStatus;
  visibility?: MaterialVisibility;
  is_official?: boolean;
  passage_title?: string | null;
  passage_content?: string | null;
  audio_url?: string | null;
  transcript?: string | null;
  task1_prompt?: string | null;
  task1_min_words?: number | null;
  task1_chart_url?: string | null;
  task1_charts?: string[] | null;
  task1_chart_type?: string | null;
  task2_prompt?: string | null;
  task2_min_words?: number | null;
  questions?: Array<{
    question_id?: string;
    question_number: number;
    question_type: QuestionType | string;
    prompt: string;
    section?: string | null;
    instruction?: string | null;
    options?: string[] | null;
    accepted_answers?: string[];
    max_words?: number | null;
    max_numbers?: number | null;
    explanation_en?: string | null;
    explanation_vi?: string | null;
  }>;
  speaking_topic_theme?: string | null;
  speaking_instructions?: string | null;
  speaking_questions?: AdminSpeakingQuestionInput[];
}
