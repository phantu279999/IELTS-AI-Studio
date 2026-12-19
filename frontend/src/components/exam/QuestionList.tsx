"use client";

import type { QuestionItem } from "@/types/ielts";

interface QuestionListProps {
  questions: QuestionItem[];
  answers: Record<string, string>;
  disabled?: boolean;
  onChange: (questionId: string, value: string) => void;
}

const TFNG_OPTIONS = ["TRUE", "FALSE", "NOT GIVEN"];

function formatWordLimitHint(q: QuestionItem): string | null {
  if (q.max_words && q.max_numbers) {
    return `Write NO MORE THAN ${q.max_words} WORD${q.max_words > 1 ? "S" : ""} AND/OR ${q.max_numbers} NUMBER${q.max_numbers > 1 ? "S" : ""}.`;
  }
  if (q.max_words) {
    return `Write NO MORE THAN ${q.max_words} WORD${q.max_words > 1 ? "S" : ""}.`;
  }
  if (q.max_numbers) {
    return `Write NO MORE THAN ${q.max_numbers} NUMBER${q.max_numbers > 1 ? "S" : ""}.`;
  }
  return null;
}

export function QuestionList({
  questions,
  answers,
  disabled = false,
  onChange,
}: QuestionListProps) {
  const sorted = [...questions].sort(
    (a, b) => a.question_number - b.question_number
  );

  const answeredCount = sorted.filter((q) => {
    const qKey = q.question_id || q.id;
    return (answers[qKey] ?? "").trim().length > 0;
  }).length;

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-white px-4 py-3 text-xs font-medium text-slate-600 shadow-sm">
        <span>
          Questions ({answeredCount} / {sorted.length} answered)
        </span>
        <div className="h-2 w-28 overflow-hidden rounded-full bg-slate-100">
          <div
            className="h-full rounded-full bg-indigo-600 transition-all"
            style={{
              width:
                sorted.length > 0
                  ? `${Math.round((answeredCount / sorted.length) * 100)}%`
                  : "0%",
            }}
          />
        </div>
      </div>

      {sorted.map((q) => {
        const qKey = q.question_id || q.id;
        const currentValue = answers[qKey] ?? "";
        const hint = q.instruction || formatWordLimitHint(q);

        return (
          <div
            key={qKey}
            className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm transition hover:border-slate-300"
          >
            <div className="flex items-start gap-3">
              <span
                className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-xs font-semibold transition ${
                  currentValue.trim().length > 0
                    ? "bg-indigo-600 text-white"
                    : "bg-indigo-50 text-indigo-700 border border-indigo-200"
                }`}
              >
                {q.question_number}
              </span>
              <div className="min-w-0 flex-1 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-sm font-medium leading-relaxed text-slate-900">
                    {q.prompt}
                  </p>
                  <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                    {q.question_type.replace("_", " ")}
                  </span>
                </div>

                {hint && (
                  <p className="text-xs font-medium text-amber-700">{hint}</p>
                )}

                {q.question_type === "tfng" ? (
                  <div className="flex flex-wrap gap-2">
                    {TFNG_OPTIONS.map((opt) => {
                      const selected =
                        currentValue.toUpperCase() === opt.toUpperCase();
                      return (
                        <button
                          key={opt}
                          type="button"
                          disabled={disabled}
                          onClick={() => onChange(qKey, opt)}
                          className={`rounded-lg border px-3.5 py-2 text-xs font-semibold tracking-wide transition ${
                            selected
                              ? "border-indigo-600 bg-indigo-600 text-white shadow-sm"
                              : "border-slate-200 bg-white text-slate-700 hover:border-indigo-300 hover:bg-indigo-50/40"
                          } disabled:cursor-not-allowed disabled:opacity-60`}
                        >
                          {opt}
                        </button>
                      );
                    })}
                  </div>
                ) : q.question_type === "mcq" &&
                  q.options &&
                  q.options.length > 0 ? (
                  <div className="space-y-2">
                    {q.options.map((opt, idx) => {
                      const prefixMatch = opt.trim().match(/^([A-Z])\s*[.):]\s*/i);
                      const letter = prefixMatch
                        ? prefixMatch[1].toUpperCase()
                        : String.fromCharCode(65 + idx);
                      const isMatch =
                        currentValue.toUpperCase() === letter ||
                        currentValue === opt;
                      return (
                        <label
                          key={opt}
                          className={`flex cursor-pointer items-center gap-3 rounded-lg border px-3.5 py-2.5 text-sm transition ${
                            isMatch
                              ? "border-indigo-600 bg-indigo-50/60 font-medium text-indigo-950"
                              : "border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50/70"
                          } ${disabled ? "cursor-not-allowed opacity-60" : ""}`}
                        >
                          <input
                            type="radio"
                            name={`q-${qKey}`}
                            value={letter}
                            checked={isMatch}
                            disabled={disabled}
                            onChange={() => onChange(qKey, letter)}
                            className="h-4 w-4 accent-indigo-600"
                          />
                          <span>{opt}</span>
                        </label>
                      );
                    })}
                  </div>
                ) : (
                  <div>
                    <input
                      type="text"
                      value={currentValue}
                      disabled={disabled}
                      onChange={(e) => onChange(qKey, e.target.value)}
                      placeholder="Type your answer..."
                      className="w-full rounded-lg border border-slate-200 bg-slate-50/40 px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 transition focus:border-indigo-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/20 disabled:bg-slate-100"
                    />
                  </div>
                )}
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
