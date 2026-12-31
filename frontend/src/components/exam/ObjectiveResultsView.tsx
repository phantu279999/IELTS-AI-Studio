"use client";
import {Review} from "@/components/study/Review";

import { useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  FileText,
  XCircle,
} from "lucide-react";
import type { QuestionItem, SectionGradeResult } from "@/types/ielts";
import { UnofficialEstimateBadge, formatBand } from "@/components/Badges";

interface ObjectiveResultsViewProps {
  audioUrl?:string|null;
  testTitle: string;
  result: SectionGradeResult;
  questions?: QuestionItem[];
  transcript?: string | null;
  passage?: string | null;
}

export function ObjectiveResultsView({
  testTitle,
  result,
  questions = [],
  transcript,passage,audioUrl,
}: ObjectiveResultsViewProps) {
  const [showTranscript, setShowTranscript] = useState(false);
  const questionMap = new Map(questions.map((q) => [q.question_id || q.id, q]));
  const finalTranscript = result.transcript || transcript;

  return (
    <div data-vocab-results className="space-y-4">
      <p className="rounded-xl border border-indigo-100 bg-indigo-50 px-4 py-3 text-sm text-indigo-800">Bôi đen một từ hoặc cụm từ tiếng Anh để tra nghĩa và lưu vào bộ từ sau khi đăng nhập.</p>
      {/* Top Score Summary Card */}
      <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              {result.skill} •{" "}
              {result.test_format === "academic"
                ? "Academic"
                : "General Training"}
            </p>
            <h2 className="mt-1 text-xl font-bold text-slate-900">
              {testTitle}
            </h2>
            <div className="mt-2.5">
              <UnofficialEstimateBadge />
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

        <div className="mt-6 grid gap-4 sm:grid-cols-3">
          <div className="rounded-xl border border-slate-900 bg-slate-900 p-5 text-white">
            <p className="text-xs font-medium uppercase tracking-wider text-slate-300">
              {result.score_label || "AI Estimated Band Score"}
            </p>
            <p className="mt-2 text-4xl font-bold tracking-tight">
              {formatBand(result.band_score)}
            </p>
            <p className="mt-1 text-xs text-slate-300">
              {result.is_official ? "Điểm chính thức" : "Điểm luyện tập tham khảo"}
            </p>
          </div>

          <div className="rounded-xl border border-slate-200 bg-slate-50 p-5">
            <p className="text-xs font-medium uppercase tracking-wider text-slate-500">
              Raw Score
            </p>
            <p className="mt-2 text-3xl font-bold text-slate-900">
              {result.raw_score}
              <span className="text-lg font-medium text-slate-400">
                {" "}
                / {result.total_questions}
              </span>
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Exact deterministic match
            </p>
          </div>

          <div className="rounded-xl border border-slate-200 bg-slate-50 p-5">
            <p className="text-xs font-medium uppercase tracking-wider text-slate-500">
              Scaled 40-Question Equivalent
            </p>
            <p className="mt-2 text-3xl font-bold text-slate-900">
              {result.scaled_raw_40}
              <span className="text-lg font-medium text-slate-400"> / 40</span>
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Converted via official-style band table
            </p>
          </div>
        </div>
      </section>

      {passage && <details className="paper"><summary className="font-bold cursor-pointer">Đọc lại bài và lưu từ mới</summary><p lang="en" className="whitespace-pre-wrap mt-4 leading-8">{passage}</p></details>}
      <Review result={result} raw={(result.skill==="reading"?passage:finalTranscript)||""} url={audioUrl}/>
      {/* Listening Transcript Toggle */}
      {result.skill === "listening" && finalTranscript && (
        <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          <button
            type="button"
            onClick={() => setShowTranscript((prev) => !prev)}
            className="flex w-full items-center justify-between px-5 py-4 text-left transition hover:bg-slate-50"
          >
            <div className="flex items-center gap-2.5">
              <FileText className="h-4 w-4 text-slate-600" />
              <span className="text-sm font-semibold text-slate-900">
                Listening Transcript
              </span>
            </div>
            {showTranscript ? (
              <ChevronUp className="h-4 w-4 text-slate-500" />
            ) : (
              <ChevronDown className="h-4 w-4 text-slate-500" />
            )}
          </button>
          {showTranscript && (
            <div className="border-t border-slate-200 bg-slate-50/70 px-5 py-4">
              <p className="whitespace-pre-line font-serif text-sm leading-7 text-slate-700">
                {finalTranscript}
              </p>
            </div>
          )}
        </section>
      )}

      {/* Per-Question Review Table */}
      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="border-b border-slate-200 px-5 py-4">
          <h3 className="text-base font-semibold text-slate-900">
            Per-Question Review
          </h3>
        </div>
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
            <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wider text-slate-500">
              <tr>
                <th className="px-4 py-3">Q#</th>
                <th className="px-4 py-3">Your Answer</th>
                <th className="px-4 py-3">Accepted Answer</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Explanation</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {result.details.map((d) => {
                const qMeta = questionMap.get(d.question_id);
                const acceptedList =
                  d.accepted_answers && d.accepted_answers.length > 0
                    ? d.accepted_answers
                    : qMeta?.accepted_answers && qMeta.accepted_answers.length > 0
                    ? qMeta.accepted_answers
                    : d.matched_answer
                    ? [d.matched_answer]
                    : [];
                const explanationEn = d.explanation_en || qMeta?.explanation_en;
                const explanationVi = d.explanation_vi || qMeta?.explanation_vi;
                const fallbackExplanation =
                  d.explanation || qMeta?.explanation || null;

                return (
                  <tr key={d.question_id} className="align-top hover:bg-slate-50/50">
                    <td className="px-4 py-3.5 font-semibold text-slate-900">
                      {d.question_number}
                    </td>
                    <td className="px-4 py-3.5">
                      <span
                        className={`font-medium ${
                          d.user_answer ? "text-slate-900" : "italic text-slate-400"
                        }`}
                      >
                        {d.user_answer || "(blank)"}
                      </span>
                      {d.failure_reason && !d.is_correct && (
                        <p className="mt-0.5 text-[11px] font-medium text-rose-600">
                          {d.failure_reason.replace(/_/g, " ")}
                        </p>
                      )}
                    </td>
                    <td className="px-4 py-3.5 font-medium text-emerald-700">
                      {acceptedList.length > 0 ? acceptedList.join(" / ") : "—"}
                    </td>
                    <td className="px-4 py-3.5">
                      {d.is_correct ? (
                        <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-700">
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          Correct
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded-full border border-rose-200 bg-rose-50 px-2.5 py-0.5 text-xs font-semibold text-rose-700">
                          <XCircle className="h-3.5 w-3.5" />
                          Incorrect
                        </span>
                      )}
                    </td>
                    <td className="max-w-md px-4 py-3.5 text-xs leading-relaxed text-slate-600">
                      {explanationVi || explanationEn ? (
                        <div className="space-y-1">
                          {explanationVi && (
                            <p className="text-slate-800">{explanationVi}</p>
                          )}
                          {explanationEn && (
                            <p className="text-slate-500">{explanationEn}</p>
                          )}
                        </div>
                      ) : (
                        fallbackExplanation || "—"
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
