import type { ReviewStatus, SessionStatus } from "@/types/ielts";
import { cn } from "@/lib/utils";

const SKILL_BADGE_STYLES: Record<string, { label: string; cls: string }> = {
  reading: {
    label: "Reading",
    cls: "bg-blue-50 text-blue-700 border-blue-200",
  },
  listening: {
    label: "Listening",
    cls: "bg-purple-50 text-purple-700 border-purple-200",
  },
  writing: {
    label: "Writing",
    cls: "bg-amber-50 text-amber-700 border-amber-200",
  },
  speaking: {
    label: "Speaking",
    cls: "bg-emerald-50 text-emerald-700 border-emerald-200",
  },
  vocabulary: {
    label: "Vocabulary",
    cls: "bg-rose-50 text-rose-700 border-rose-200",
  },
  full_test: {
    label: "Full Test",
    cls: "bg-indigo-50 text-indigo-700 border-indigo-200",
  },
};

export function SkillBadge({
  skill,
  className,
}: {
  skill: string;
  className?: string;
}) {
  const key = (skill || "").toLowerCase();
  const entry = SKILL_BADGE_STYLES[key] || {
    label: skill,
    cls: "bg-slate-100 text-slate-700 border-slate-200",
  };
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium",
        entry.cls,
        className
      )}
    >
      {entry.label}
    </span>
  );
}

export function LevelBadge({
  level,
  bandRange,
  className,
}: {
  level?: string | null;
  bandRange?: string | null;
  className?: string;
}) {
  const normLevel = (level || "").toUpperCase();
  const normBand = (bandRange || "").trim();

  let cls = "bg-sky-50 text-sky-700 border-sky-200";
  if (
    normLevel === "A1" ||
    normLevel === "A2" ||
    normBand === "4.0-5.5"
  ) {
    cls = "bg-green-50 text-green-700 border-green-200";
  } else if (
    normLevel === "C1" ||
    normLevel === "C2" ||
    normBand.startsWith("7.5") ||
    normBand.startsWith("8.")
  ) {
    cls = "bg-violet-50 text-violet-700 border-violet-200";
  }

  const text =
    normLevel && normBand
      ? `${normLevel} · ${normBand}`
      : normLevel || normBand || "B2";

  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium",
        cls,
        className
      )}
    >
      {text}
    </span>
  );
}

export function StatusBadge({ status }: { status: SessionStatus | string }) {
  const styles: Record<string, string> = {
    CREATED: "bg-slate-100 text-slate-700 border-slate-200",
    IN_PROGRESS: "bg-blue-50 text-blue-700 border-blue-200",
    SUBMITTED: "bg-indigo-50 text-indigo-700 border-indigo-200",
    PREPROCESSING: "bg-amber-50 text-amber-700 border-amber-200",
    SCORING: "bg-amber-50 text-amber-700 border-amber-200",
    QUALITY_CHECK: "bg-amber-50 text-amber-700 border-amber-200",
    COMPLETED: "bg-emerald-50 text-emerald-700 border-emerald-200",
    MANUAL_REVIEW: "bg-orange-50 text-orange-700 border-orange-200",
    NEEDS_RETRY: "bg-rose-50 text-rose-700 border-rose-200",
    FAILED: "bg-rose-50 text-rose-700 border-rose-200",
    published: "bg-emerald-50 text-emerald-700 border-emerald-200",
    draft: "bg-slate-100 text-slate-600 border-slate-200",
  };

  const cls =
    styles[status] || "bg-slate-100 text-slate-700 border-slate-200";

  return (
    <span
      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium tracking-wide ${cls}`}
    >
      {status.replace(/_/g, " ")}
    </span>
  );
}

const REVIEW_STATUS_META: Record<
  ReviewStatus,
  { label: string; cls: string; dot: string }
> = {
  draft: {
    label: "Bản nháp",
    cls: "bg-slate-100 text-slate-600 border-slate-200",
    dot: "bg-slate-400",
  },
  pending_review: {
    label: "Chờ duyệt",
    cls: "bg-amber-50 text-amber-700 border-amber-200",
    dot: "bg-amber-500",
  },
  approved: {
    label: "Đã xuất bản",
    cls: "bg-emerald-50 text-emerald-700 border-emerald-200",
    dot: "bg-emerald-500",
  },
  rejected: {
    label: "Bị từ chối",
    cls: "bg-rose-50 text-rose-700 border-rose-200",
    dot: "bg-rose-500",
  },
};

export function ReviewStatusBadge({
  status,
  className,
}: {
  status?: ReviewStatus | string | null;
  className?: string;
}) {
  const key = ((status || "draft") as ReviewStatus) in REVIEW_STATUS_META
    ? (status as ReviewStatus)
    : "draft";
  const meta = REVIEW_STATUS_META[key];

  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium",
        meta.cls,
        className
      )}
    >
      <span className={cn("h-1.5 w-1.5 rounded-full", meta.dot)} />
      {meta.label}
    </span>
  );
}

export function UnofficialEstimateBadge({
  compact = false,
}: {
  compact?: boolean;
}) {
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-xs font-medium text-amber-800">
      <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />
      {compact
        ? "Unofficial (is_official: false)"
        : "Unofficial Practice Estimate (is_official: false)"}
    </span>
  );
}

export function formatBand(band?: number | null): string {
  if (band === null || band === undefined || Number.isNaN(band)) return "—";
  return band.toFixed(1);
}

export function formatDateTime(iso?: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function formatShortDate(iso?: string | null): string {
  if (!iso) return "Due now";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}
