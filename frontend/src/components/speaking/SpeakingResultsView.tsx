"use client";

import { useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Cpu,
  Play,
  Sparkles,
  Timer,
  XCircle,
} from "lucide-react";
import type {
  SpeakingCriterionKey,
  SpeakingQuestionFeedback,
  SpeakingScoringOutput,
} from "@/types/ielts";
import { UnofficialEstimateBadge, formatBand } from "@/components/Badges";
import {
  InteractiveTranscriptPlayer,
  type SeekRequest,
} from "@/components/speaking/InteractiveTranscriptPlayer";

interface SpeakingResultsViewProps {
  testTitle: string;
  result: SpeakingScoringOutput;
}

type FeedbackTab = "strengths" | "improvements" | "upgraded" | "sample";

const CRITERION_LABELS: Record<SpeakingCriterionKey, string> = {
  fluency_coherence: "Fluency & Coherence",
  lexical_resource: "Lexical Resource",
  grammatical_range_accuracy: "Grammatical Range & Accuracy",
  pronunciation: "Pronunciation",
};

function formatMs(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(m).padStart(2, "0")}:${String(rem).padStart(2, "0")}`;
}

export function SpeakingResultsView({
  testTitle,
  result,
}: SpeakingResultsViewProps) {
  const feedbacks = result.question_feedbacks || [];
  const [selectedIdx, setSelectedIdx] = useState(0);
  const [activeTab, setActiveTab] = useState<FeedbackTab>("strengths");
  const [seekRequest, setSeekRequest] = useState<SeekRequest | null>(null);

  const activeFeedback: SpeakingQuestionFeedback | null =
    feedbacks[selectedIdx] ?? null;

  const triggerSeek = (ms: number) => {
    setSeekRequest({ ms, nonce: Date.now() + Math.random() });
  };

  // Aggregate fluency stats across all answered questions
  const avgWpm =
    feedbacks.length > 0
      ? Math.round(
          feedbacks.reduce(
            (acc, f) => acc + (f.fluency_metrics?.speech_rate_wpm || 0),
            0
          ) / feedbacks.length
        )
      : 0;
  const totalPauses1s = feedbacks.reduce(
    (acc, f) => acc + (f.fluency_metrics?.pauses_over_1_0s || 0),
    0
  );
  const totalFillers = feedbacks.reduce(
    (acc, f) => acc + (f.fluency_metrics?.filler_word_count || 0),
    0
  );

  return (
    <div data-vocab-results className="space-y-4">
      <p className="rounded-xl border border-indigo-100 bg-indigo-50 px-4 py-3 text-sm text-indigo-800">Bôi đen một từ hoặc cụm từ tiếng Anh để tra nghĩa và lưu vào bộ từ sau khi đăng nhập.</p>
      {/* Level 1 — Summary Band */}
      <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-rose-700">
              Level 1 — Speaking Score Summary
            </p>
            <h1 className="mt-1 text-xl font-bold text-slate-900">
              {testTitle}
            </h1>
            <div className="mt-2.5 flex flex-wrap items-center gap-2">
              <UnofficialEstimateBadge />
              {result.requires_human_review && (
                <span className="inline-flex items-center gap-1 rounded-full border border-orange-200 bg-orange-50 px-2.5 py-0.5 text-xs font-medium text-orange-800">
                  <AlertTriangle className="h-3.5 w-3.5" />
                  Requires Human Review
                </span>
              )}
              {result.insufficient_audio_quality && (
                <span className="inline-flex items-center gap-1 rounded-full border border-rose-200 bg-rose-50 px-2.5 py-0.5 text-xs font-medium text-rose-800">
                  <AlertTriangle className="h-3.5 w-3.5" />
                  Insufficient Audio Quality
                </span>
              )}
            </div>
          </div>

          <Link
            href="/"
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to Dashboard
          </Link>
        </div>

        {(result.insufficient_audio_quality ||
          result.requires_human_review ||
          (result.guardrails_triggered &&
            result.guardrails_triggered.length > 0)) && (
          <div className="mt-4 flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
            <div className="space-y-1">
              <p className="font-semibold">Quality &amp; Confidence Notice</p>
              <p>
                Guardrails triggered:{" "}
                <strong>
                  {(result.guardrails_triggered || []).join(", ") ||
                    "review_required"}
                </strong>
                .{" "}
                {result.insufficient_audio_quality
                  ? "One or more recordings had low audio quality, so pronunciation could not be reliably scored."
                  : "Low ASR confidence or review flags were detected; treat this estimate with extra caution."}
              </p>
            </div>
          </div>
        )}

        <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-xl border border-slate-900 bg-slate-900 p-5 text-white">
            <p className="text-xs font-medium uppercase tracking-wider text-slate-300">
              {result.score_label || "AI Estimated Band Score"}
            </p>
            <p className="mt-2 text-4xl font-bold tracking-tight">
              {result.overall_band !== null && result.overall_band !== undefined
                ? formatBand(result.overall_band)
                : "N/A"}
            </p>
            <p className="mt-1 text-xs text-slate-300">
              {result.is_official ? "Điểm chính thức" : "Điểm luyện tập tham khảo"}
            </p>
          </div>

          <div className="rounded-xl border border-slate-200 bg-slate-50 p-5">
            <p className="text-xs font-medium uppercase tracking-wider text-slate-500">
              Speech Rate
            </p>
            <p className="mt-2 text-3xl font-bold text-slate-900">
              {avgWpm}
              <span className="text-sm font-medium text-slate-500"> WPM</span>
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Pauses &gt;1s: {totalPauses1s} • Fillers: {totalFillers}
            </p>
          </div>

          <div className="rounded-xl border border-slate-200 bg-slate-50 p-5">
            <p className="text-xs font-medium uppercase tracking-wider text-slate-500">
              AI Confidence
            </p>
            <p className="mt-2 text-3xl font-bold text-slate-900">
              {Math.round((result.confidence ?? 0) * 100)}%
            </p>
            <p className="mt-1 text-xs text-slate-500">
              ASR Confidence: {Math.round((result.avg_asr_confidence ?? 0) * 100)}%
            </p>
          </div>

          <div className="rounded-xl border border-slate-200 bg-slate-50 p-5">
            <p className="text-xs font-medium uppercase tracking-wider text-slate-500">
              Questions Evaluated
            </p>
            <p className="mt-2 text-3xl font-bold text-slate-900">
              {feedbacks.length}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Parts 1, 2 &amp; 3 combined
            </p>
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-4 rounded-xl border border-slate-100 bg-slate-50 px-4 py-2.5 text-xs text-slate-600">
          <span className="inline-flex items-center gap-1.5">
            <Cpu className="h-3.5 w-3.5 text-slate-400" />
            Model:{" "}
            <strong className="text-slate-800">{result.model_version}</strong>
          </span>
          <span>
            Rubric:{" "}
            <strong className="text-slate-800">{result.rubric_version}</strong>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <Timer className="h-3.5 w-3.5 text-slate-400" />
            Processing:{" "}
            <strong className="text-slate-800">
              {result.processing_time_ms} ms
            </strong>
          </span>
        </div>
      </section>

      {/* Level 2 — 4 Criteria Cards */}
      <section className="space-y-4">
        <h2 className="text-base font-semibold text-slate-900">
          Level 2 — IELTS Speaking 4 Criteria Breakdown
        </h2>

        <div className="grid gap-4 md:grid-cols-2">
          {result.criteria.map((c) => {
            const isInsufficient = c.status === "insufficient_audio_quality";
            return (
              <div
                key={c.criterion}
                className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
              >
                <div>
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <h3 className="text-sm font-semibold text-slate-900">
                        {CRITERION_LABELS[c.criterion] || c.criterion}
                      </h3>
                      <p className="mt-0.5 text-[11px] text-slate-500">
                        Confidence: {Math.round((c.confidence ?? 0) * 100)}%
                      </p>
                    </div>
                    {isInsufficient ? (
                      <span className="shrink-0 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1 text-xs font-semibold text-rose-700">
                        Insufficient Audio Quality
                      </span>
                    ) : (
                      <span className="shrink-0 rounded-lg bg-slate-900 px-2.5 py-1 text-sm font-bold text-white">
                        Band {formatBand(c.band)}
                      </span>
                    )}
                  </div>

                  <p className="mt-3 text-sm leading-relaxed text-slate-700">
                    {c.summary_vi}
                  </p>

                  <div className="mt-4 grid gap-3 sm:grid-cols-2">
                    <div className="rounded-xl border border-emerald-100 bg-emerald-50/50 p-3">
                      <p className="flex items-center gap-1.5 text-xs font-semibold text-emerald-800">
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        Strengths
                      </p>
                      <ul className="mt-1.5 space-y-1 text-xs text-emerald-900">
                        {(c.strengths || []).map((s, i) => (
                          <li key={i} className="leading-relaxed">
                            • {s}
                          </li>
                        ))}
                      </ul>
                    </div>

                    <div className="rounded-xl border border-rose-100 bg-rose-50/50 p-3">
                      <p className="flex items-center gap-1.5 text-xs font-semibold text-rose-800">
                        <XCircle className="h-3.5 w-3.5" />
                        Weaknesses
                      </p>
                      <ul className="mt-1.5 space-y-1 text-xs text-rose-900">
                        {(c.weaknesses || []).map((w, i) => (
                          <li key={i} className="leading-relaxed">
                            • {w}
                          </li>
                        ))}
                      </ul>
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Level 3 — Per-Question Interactive Transcript & 4-Tab Feedback */}
      {activeFeedback && (
        <section className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-semibold text-slate-900">
              Level 3 — Question-by-Question Interactive Review
            </h2>
            <span className="text-xs text-slate-500">
              Select a question below to replay audio and inspect synced
              feedback
            </span>
          </div>

          {/* Question Selector Pills */}
          <div className="flex flex-wrap gap-2">
            {feedbacks.map((fb, idx) => (
              <button
                key={fb.answer_id || `${fb.question_id}-${idx}`}
                type="button"
                onClick={() => {
                  setSelectedIdx(idx);
                  setSeekRequest(null);
                }}
                className={`rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
                  selectedIdx === idx
                    ? "border-slate-900 bg-slate-900 text-white"
                    : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                }`}
              >
                Part {fb.part} • Q{idx + 1}
              </button>
            ))}
          </div>

          {/* Prompt + Per-Question Fluency Strip */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <p className="text-xs font-semibold uppercase tracking-wider text-rose-700">
              Part {activeFeedback.part} Prompt
            </p>
            <p className="mt-1 text-base font-semibold text-slate-900">
              {activeFeedback.prompt_text}
            </p>
            {activeFeedback.fluency_metrics && (
              <div className="mt-3 flex flex-wrap gap-3 text-xs text-slate-600">
                <span className="rounded-lg bg-slate-100 px-2.5 py-1">
                  Words:{" "}
                  <strong>{activeFeedback.fluency_metrics.word_count}</strong>
                </span>
                <span className="rounded-lg bg-slate-100 px-2.5 py-1">
                  Speech Rate:{" "}
                  <strong>
                    {Math.round(activeFeedback.fluency_metrics.speech_rate_wpm)}{" "}
                    WPM
                  </strong>
                </span>
                <span className="rounded-lg bg-slate-100 px-2.5 py-1">
                  Articulation:{" "}
                  <strong>
                    {Math.round(
                      activeFeedback.fluency_metrics.articulation_rate_wpm
                    )}{" "}
                    WPM
                  </strong>
                </span>
                <span className="rounded-lg bg-slate-100 px-2.5 py-1">
                  Mean Run:{" "}
                  <strong>
                    {activeFeedback.fluency_metrics.mean_length_of_run.toFixed(1)}w
                  </strong>
                </span>
                <span className="rounded-lg bg-slate-100 px-2.5 py-1">
                  Fillers:{" "}
                  <strong>
                    {activeFeedback.fluency_metrics.filler_word_count}
                  </strong>
                </span>
              </div>
            )}
          </div>

          {/* Interactive Transcript Player */}
          <InteractiveTranscriptPlayer
            audioUrl={activeFeedback.audio_url}
            words={activeFeedback.words || []}
            punctuatedTranscript={activeFeedback.punctuated_transcript}
            strengths={activeFeedback.strengths || []}
            improvements={activeFeedback.improvements || []}
            pronunciationIssues={activeFeedback.pronunciation_issues || []}
            seekRequest={seekRequest}
          />

          {/* 4-Tab Feedback Panel */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-4">
              {(
                [
                  {
                    key: "strengths",
                    label: `Ưu điểm (${activeFeedback.strengths?.length || 0})`,
                  },
                  {
                    key: "improvements",
                    label: `Cần cải thiện (${
                      (activeFeedback.improvements?.length || 0) +
                      (activeFeedback.pronunciation_issues?.length || 0)
                    })`,
                  },
                  { key: "upgraded", label: "Bài nâng cấp" },
                  { key: "sample", label: "Bài mẫu" },
                ] as const
              ).map((t) => (
                <button
                  key={t.key}
                  type="button"
                  onClick={() => setActiveTab(t.key)}
                  className={`rounded-xl px-4 py-2 text-xs font-semibold transition ${
                    activeTab === t.key
                      ? "bg-slate-900 text-white"
                      : "bg-slate-100 text-slate-700 hover:bg-slate-200"
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            <div className="mt-4">
              {activeTab === "strengths" && (
                <div className="space-y-3">
                  {(activeFeedback.strengths || []).length === 0 ? (
                    <p className="text-sm text-slate-500">
                      No specific strength highlights recorded for this answer.
                    </p>
                  ) : (
                    activeFeedback.strengths.map((item, idx) => (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => triggerSeek(item.start_ms)}
                        className="w-full rounded-xl border border-emerald-200 bg-emerald-50/50 p-4 text-left transition hover:bg-emerald-50"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-emerald-900">
                            &ldquo;{item.text}&rdquo;
                          </span>
                          <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 font-mono text-[11px] font-semibold text-emerald-800">
                            <Play className="h-3 w-3" />
                            {formatMs(item.start_ms)}
                          </span>
                        </div>
                        <p className="mt-1.5 text-xs leading-relaxed text-emerald-900/90">
                          {item.explanation_vi}
                        </p>
                      </button>
                    ))
                  )}
                </div>
              )}

              {activeTab === "improvements" && (
                <div className="space-y-3">
                  {(activeFeedback.pronunciation_issues || []).map((p, idx) => (
                    <button
                      key={`pron-${idx}`}
                      type="button"
                      onClick={() => triggerSeek(p.start_ms)}
                      className="w-full rounded-xl border border-rose-200 bg-rose-50/50 p-4 text-left transition hover:bg-rose-50"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className="rounded bg-rose-100 px-2 py-0.5 text-xs font-bold text-rose-800">
                            Pronunciation
                          </span>
                          <span className="font-semibold text-slate-900">
                            {p.word}
                          </span>
                          <span className="font-mono text-xs text-slate-500">
                            {p.expected_ipa}
                          </span>
                        </div>
                        <span className="inline-flex items-center gap-1 rounded-full bg-rose-100 px-2.5 py-0.5 font-mono text-[11px] font-semibold text-rose-800">
                          <Play className="h-3 w-3" />
                          {formatMs(p.start_ms)}
                        </span>
                      </div>
                      <p className="mt-1.5 text-xs font-medium text-rose-800">
                        {p.observed_issue}
                      </p>
                      <p className="mt-1 text-xs leading-relaxed text-slate-700">
                        {p.suggestion_vi}
                      </p>
                    </button>
                  ))}

                  {(activeFeedback.improvements || []).map((item, idx) => (
                    <button
                      key={`imp-${idx}`}
                      type="button"
                      onClick={() => triggerSeek(item.start_ms)}
                      className="w-full rounded-xl border border-amber-200 bg-amber-50/50 p-4 text-left transition hover:bg-amber-50"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className="rounded bg-amber-100 px-2 py-0.5 text-xs font-bold text-amber-800">
                            {CRITERION_LABELS[item.criterion] || item.criterion}
                          </span>
                          <span className="font-semibold text-slate-900">
                            &ldquo;{item.text}&rdquo;
                          </span>
                        </div>
                        <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-0.5 font-mono text-[11px] font-semibold text-amber-800">
                          <Play className="h-3 w-3" />
                          {formatMs(item.start_ms)}
                        </span>
                      </div>
                      <p className="mt-1.5 text-xs leading-relaxed text-slate-700">
                        {item.explanation_vi}
                      </p>
                    </button>
                  ))}

                  {(activeFeedback.improvements || []).length === 0 &&
                    (activeFeedback.pronunciation_issues || []).length === 0 && (
                      <p className="text-sm text-slate-500">
                        No improvement issues flagged for this answer.
                      </p>
                    )}
                </div>
              )}

              {activeTab === "upgraded" && (
                <div className="space-y-2">
                  <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-violet-700">
                    <Sparkles className="h-4 w-4" />
                    Upgraded Version (Preserving your core ideas)
                  </p>
                  <div className="rounded-xl border border-violet-200 bg-violet-50/30 p-4 font-serif text-[15px] leading-8 text-slate-800 whitespace-pre-line">
                    {activeFeedback.upgraded_answer ||
                      "No upgraded version available."}
                  </div>
                </div>
              )}

              {activeTab === "sample" && (
                <div className="space-y-2">
                  <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-emerald-700">
                    <Sparkles className="h-4 w-4" />
                    Band 8.0+ Sample Answer
                  </p>
                  <div className="rounded-xl border border-emerald-200 bg-emerald-50/30 p-4 font-serif text-[15px] leading-8 text-slate-800 whitespace-pre-line">
                    {activeFeedback.sample_answer ||
                      "No sample answer available."}
                  </div>
                </div>
              )}
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
