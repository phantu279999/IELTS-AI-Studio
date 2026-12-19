"use client";

import { useMemo, useState } from "react";
import { ArrowRight, Info, Sparkles } from "lucide-react";
import type { CriterionIssue, CriterionKey } from "@/types/ielts";

interface OffsetHighlighterProps {
  essayText: string;
  issues: CriterionIssue[];
  minimalRevision: string;
  upgradedRevision: string;
}

type ViewTab = "original" | "minimal" | "upgraded";

const CRITERION_STYLES: Record<
  CriterionKey,
  { label: string; highlight: string; activeHighlight: string; badge: string }
> = {
  task_achievement: {
    label: "Task Achievement / Response",
    highlight: "bg-blue-100/90 text-blue-950 border-b-2 border-blue-400 hover:bg-blue-200",
    activeHighlight: "bg-blue-200 text-blue-950 border-b-2 border-blue-600 ring-2 ring-blue-300",
    badge: "bg-blue-50 text-blue-700 border-blue-200",
  },
  coherence_cohesion: {
    label: "Coherence & Cohesion",
    highlight: "bg-amber-100/90 text-amber-950 border-b-2 border-amber-400 hover:bg-amber-200",
    activeHighlight: "bg-amber-200 text-amber-950 border-b-2 border-amber-600 ring-2 ring-amber-300",
    badge: "bg-amber-50 text-amber-700 border-amber-200",
  },
  lexical_resource: {
    label: "Lexical Resource",
    highlight: "bg-violet-100/90 text-violet-950 border-b-2 border-violet-400 hover:bg-violet-200",
    activeHighlight: "bg-violet-200 text-violet-950 border-b-2 border-violet-600 ring-2 ring-violet-300",
    badge: "bg-violet-50 text-violet-700 border-violet-200",
  },
  grammatical_range_accuracy: {
    label: "Grammatical Range & Accuracy",
    highlight: "bg-rose-100/90 text-rose-950 border-b-2 border-rose-400 hover:bg-rose-200",
    activeHighlight: "bg-rose-200 text-rose-950 border-b-2 border-rose-600 ring-2 ring-rose-300",
    badge: "bg-rose-50 text-rose-700 border-rose-200",
  },
};

const SEVERITY_BADGE: Record<CriterionIssue["severity"], string> = {
  minor: "bg-slate-100 text-slate-700",
  moderate: "bg-amber-100 text-amber-800",
  major: "bg-rose-100 text-rose-800",
};

interface Segment {
  text: string;
  issue?: CriterionIssue;
  issueIndex?: number;
}

export function OffsetHighlighter({
  essayText,
  issues,
  minimalRevision,
  upgradedRevision,
}: OffsetHighlighterProps) {
  const [activeTab, setActiveTab] = useState<ViewTab>("original");
  const [selectedIndex, setSelectedIndex] = useState<number | null>(
    issues.length > 0 ? 0 : null
  );

  const validIssues = useMemo(() => {
    return [...issues]
      .filter(
        (issue) =>
          typeof issue.start_offset === "number" &&
          typeof issue.end_offset === "number" &&
          issue.start_offset >= 0 &&
          issue.end_offset <= essayText.length &&
          issue.start_offset < issue.end_offset
      )
      .sort((a, b) => a.start_offset - b.start_offset);
  }, [essayText, issues]);

  const segments = useMemo<Segment[]>(() => {
    if (!essayText) return [];
    const result: Segment[] = [];
    let cursor = 0;

    validIssues.forEach((issue, idx) => {
      if (issue.start_offset < cursor) {
        // Overlapping span; skip inline slicing to prevent duplicating text
        return;
      }
      if (issue.start_offset > cursor) {
        result.push({ text: essayText.slice(cursor, issue.start_offset) });
      }
      result.push({
        text: essayText.slice(issue.start_offset, issue.end_offset),
        issue,
        issueIndex: idx,
      });
      cursor = issue.end_offset;
    });

    if (cursor < essayText.length) {
      result.push({ text: essayText.slice(cursor) });
    }
    return result;
  }, [essayText, validIssues]);

  const activeIssue =
    selectedIndex !== null && validIssues[selectedIndex]
      ? validIssues[selectedIndex]
      : null;

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-4">
        <div>
          <h3 className="text-base font-semibold text-slate-900">
            Level 3 — Interactive Offset Feedback &amp; Revisions
          </h3>
          <p className="mt-0.5 text-xs text-slate-500">
            Click or hover any highlighted span in your essay to inspect the
            suggested fix and Vietnamese explanation.
          </p>
        </div>

        <div className="inline-flex rounded-xl border border-slate-200 bg-slate-100 p-1">
          {(
            [
              { key: "original", label: "Original + Highlights" },
              { key: "minimal", label: "Minimal Fix" },
              { key: "upgraded", label: "Upgraded Version" },
            ] as const
          ).map((tab) => (
            <button
              key={tab.key}
              type="button"
              onClick={() => setActiveTab(tab.key)}
              className={`rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                activeTab === tab.key
                  ? "bg-white text-slate-900 shadow-sm"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {activeTab === "original" && (
        <div className="mt-5 grid gap-6 lg:grid-cols-12">
          {/* Annotated Essay */}
          <div className="space-y-4 lg:col-span-7">
            {/* Legend */}
            <div className="flex flex-wrap gap-2">
              {(Object.keys(CRITERION_STYLES) as CriterionKey[]).map((key) => (
                <span
                  key={key}
                  className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${CRITERION_STYLES[key].badge}`}
                >
                  {CRITERION_STYLES[key].label}
                </span>
              ))}
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50/50 p-5 font-serif text-[15px] leading-8 text-slate-800 whitespace-pre-wrap">
              {essayText ? (
                segments.map((seg, idx) => {
                  if (!seg.issue || seg.issueIndex === undefined) {
                    return <span key={idx}>{seg.text}</span>;
                  }
                  const style = CRITERION_STYLES[seg.issue.criterion];
                  const isSelected = selectedIndex === seg.issueIndex;
                  return (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => setSelectedIndex(seg.issueIndex ?? null)}
                      onMouseEnter={() =>
                        setSelectedIndex(seg.issueIndex ?? null)
                      }
                      className={`inline rounded px-0.5 text-left transition cursor-pointer ${
                        isSelected ? style.activeHighlight : style.highlight
                      }`}
                    >
                      {seg.text}
                    </button>
                  );
                })
              ) : (
                <span className="italic text-slate-400">
                  No essay text submitted for this task.
                </span>
              )}
            </div>
          </div>

          {/* Issue Inspector Sidebar */}
          <div className="space-y-4 lg:col-span-5">
            {activeIssue ? (
              <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span
                    className={`inline-flex rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
                      CRITERION_STYLES[activeIssue.criterion].badge
                    }`}
                  >
                    {CRITERION_STYLES[activeIssue.criterion].label}
                  </span>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase ${
                      SEVERITY_BADGE[activeIssue.severity]
                    }`}
                  >
                    {activeIssue.severity}
                  </span>
                </div>

                <div className="mt-3 space-y-2 rounded-lg border border-slate-100 bg-slate-50 p-3 text-sm">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded bg-rose-100 px-2 py-0.5 font-medium text-rose-800 line-through">
                      {activeIssue.original}
                    </span>
                    <ArrowRight className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                    <span className="rounded bg-emerald-100 px-2 py-0.5 font-semibold text-emerald-800">
                      {activeIssue.replacement}
                    </span>
                  </div>
                  <p className="text-[11px] font-mono text-slate-400">
                    Offsets: [{activeIssue.start_offset}, {activeIssue.end_offset}]
                  </p>
                </div>

                <div className="mt-3">
                  <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                    Giải thích (Explanation)
                  </p>
                  <p className="mt-1 text-sm leading-relaxed text-slate-700">
                    {activeIssue.explanation_vi}
                  </p>
                </div>
              </div>
            ) : (
              <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50 p-5 text-center text-xs text-slate-500">
                <Info className="mx-auto mb-2 h-5 w-5 text-slate-400" />
                {validIssues.length > 0
                  ? "Select a highlighted phrase to inspect the correction."
                  : "No verified offset issues detected in this essay."}
              </div>
            )}

            {/* Quick list of all issues */}
            {validIssues.length > 0 && (
              <div className="space-y-2">
                <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                  All Verified Issues ({validIssues.length})
                </p>
                <div className="max-h-72 space-y-1.5 overflow-y-auto pr-1">
                  {validIssues.map((issue, idx) => (
                    <button
                      key={`${issue.start_offset}-${issue.end_offset}-${idx}`}
                      type="button"
                      onClick={() => setSelectedIndex(idx)}
                      className={`w-full rounded-lg border px-3 py-2 text-left text-xs transition ${
                        selectedIndex === idx
                          ? "border-slate-900 bg-slate-900 text-white"
                          : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate font-medium">
                          {issue.original} → {issue.replacement}
                        </span>
                        <span className="shrink-0 text-[10px] uppercase opacity-75">
                          {issue.severity}
                        </span>
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {activeTab === "minimal" && (
        <div className="mt-5 space-y-3">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-emerald-700">
            <Sparkles className="h-4 w-4" />
            <span>Minimal Fix Revision (Preserves your voice &amp; structure)</span>
          </div>
          <div className="rounded-xl border border-emerald-200 bg-emerald-50/30 p-5 font-serif text-[15px] leading-8 text-slate-800 whitespace-pre-wrap">
            {minimalRevision || "No minimal revision available."}
          </div>
        </div>
      )}

      {activeTab === "upgraded" && (
        <div className="mt-5 space-y-3">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-violet-700">
            <Sparkles className="h-4 w-4" />
            <span>Band 8.0+ Upgraded Revision</span>
          </div>
          <div className="rounded-xl border border-violet-200 bg-violet-50/30 p-5 font-serif text-[15px] leading-8 text-slate-800 whitespace-pre-wrap">
            {upgradedRevision || "No upgraded revision available."}
          </div>
        </div>
      )}
    </section>
  );
}
