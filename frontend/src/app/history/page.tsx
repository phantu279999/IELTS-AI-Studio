"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  ArrowRight,
  Award,
  BookOpenText,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Headphones,
  History,
  Loader2,
  LogIn,
  Mic,
  PenTool,
  RefreshCw,
  TrendingUp,
  UserPlus,
} from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { getMyHistory, getMyStats } from "@/lib/api";
import type {
  MeHistoryItem,
  MeStatsResponse,
} from "@/types/ielts";
import {
  SkillBadge,
  StatusBadge,
  UnofficialEstimateBadge,
  formatBand,
  formatDateTime,
} from "@/components/Badges";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";

const SKILL_FILTERS = [
  { value: "", label: "Tất cả kỹ năng" },
  { value: "reading", label: "Reading" },
  { value: "listening", label: "Listening" },
  { value: "writing", label: "Writing" },
  { value: "speaking", label: "Speaking" },
];

const STATUS_FILTERS = [
  { value: "", label: "Tất cả trạng thái" },
  { value: "COMPLETED", label: "Completed" },
  { value: "IN_PROGRESS", label: "In Progress" },
  { value: "NEEDS_RETRY", label: "Needs Retry" },
  { value: "MANUAL_REVIEW", label: "Manual Review" },
  { value: "FAILED", label: "Failed" },
];

const SKILL_CARDS = [
  {
    key: "reading" as const,
    label: "Reading",
    icon: BookOpenText,
    accent: "bg-blue-50 text-blue-600 border-blue-100",
    bar: "bg-blue-500",
  },
  {
    key: "listening" as const,
    label: "Listening",
    icon: Headphones,
    accent: "bg-purple-50 text-purple-600 border-purple-100",
    bar: "bg-purple-500",
  },
  {
    key: "writing" as const,
    label: "Writing",
    icon: PenTool,
    accent: "bg-amber-50 text-amber-600 border-amber-100",
    bar: "bg-amber-500",
  },
  {
    key: "speaking" as const,
    label: "Speaking",
    icon: Mic,
    accent: "bg-emerald-50 text-emerald-600 border-emerald-100",
    bar: "bg-emerald-500",
  },
];

const SKILL_BAR_COLOR: Record<string, string> = {
  reading: "bg-blue-500",
  listening: "bg-purple-500",
  writing: "bg-amber-500",
  speaking: "bg-emerald-500",
};

const PAGE_SIZE = 15;

export default function HistoryPage() {
  const { user, loading: authLoading } = useAuth();

  const [stats, setStats] = useState<MeStatsResponse | null>(null);
  const [items, setItems] = useState<MeHistoryItem[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [skillFilter, setSkillFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    setError(null);
    try {
      const [statsRes, historyRes] = await Promise.all([
        getMyStats(),
        getMyHistory({
          skill: skillFilter || undefined,
          status: statusFilter || undefined,
          page,
          page_size: PAGE_SIZE,
        }),
      ]);
      setStats(statsRes);
      setItems(historyRes.items || []);
      setTotal(historyRes.total || 0);
      setTotalPages(Math.max(1, historyRes.total_pages || 1));
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Không thể tải lịch sử thi & thống kê cá nhân."
      );
    } finally {
      setLoading(false);
    }
  }, [user, skillFilter, statusFilter, page]);

  useEffect(() => {
    if (authLoading) return;
    if (!user) {
      setLoading(false);
      return;
    }
    void loadData();
  }, [authLoading, user, loadData]);

  if (authLoading) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-10 w-64" />
        <div className="grid gap-4 sm:grid-cols-3">
          <Skeleton className="h-24 rounded-xl" />
          <Skeleton className="h-24 rounded-xl" />
          <Skeleton className="h-24 rounded-xl" />
        </div>
        <Skeleton className="h-64 rounded-xl" />
      </div>
    );
  }

  if (!user) {
    return (
      <div className="mx-auto max-w-lg py-12">
        <Card className="shadow-sm">
          <CardContent className="flex flex-col items-center px-6 py-10 text-center">
            <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-indigo-50 text-indigo-600">
              <History className="h-7 w-7" />
            </div>
            <h1 className="mt-4 text-xl font-bold tracking-tight text-slate-900">
              Lịch sử thi &amp; Tiến độ cá nhân
            </h1>
            <p className="mt-2 text-sm leading-relaxed text-slate-600">
              Đăng nhập để xem thống kê Band Score theo từng kỹ năng, biểu đồ
              tiến bộ và toàn bộ lịch sử làm bài của riêng bạn.
            </p>
            <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
              <Button asChild>
                <Link href="/login?next=/history">
                  <LogIn className="h-4 w-4" />
                  Đăng nhập
                </Link>
              </Button>
              <Button asChild variant="outline">
                <Link href="/register">
                  <UserPlus className="h-4 w-4" />
                  Đăng ký tài khoản
                </Link>
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>
    );
  }

  const trend = stats?.band_trend || [];

  return (
    <div className="space-y-6">
      {/* Header */}
      <section className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
            Lịch sử thi &amp; Tiến độ
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Thống kê cá nhân cho{" "}
            <strong className="text-slate-700">
              {user.full_name || user.username}
            </strong>{" "}
            — theo dõi Band trung bình 4 kỹ năng và tiến bộ qua từng bài thi.
          </p>
        </div>
        <UnofficialEstimateBadge compact />
      </section>

      {/* Overall Summary KPI */}
      <section className="grid gap-4 sm:grid-cols-3">
        <Card>
          <CardContent className="flex items-center gap-4 p-5">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600">
              <ClipboardList className="h-5 w-5" />
            </div>
            <div>
              <p className="text-xs font-medium text-slate-500">
                Tổng số phiên thi
              </p>
              <p className="mt-0.5 text-2xl font-bold text-slate-900">
                {stats?.total_sessions ?? 0}
              </p>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="flex items-center gap-4 p-5">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600">
              <CheckCircle2 className="h-5 w-5" />
            </div>
            <div>
              <p className="text-xs font-medium text-slate-500">
                Bài thi đã hoàn thành
              </p>
              <p className="mt-0.5 text-2xl font-bold text-slate-900">
                {stats?.completed_sessions ?? 0}
              </p>
            </div>
          </CardContent>
        </Card>

        <Card className="border-indigo-200/70 bg-gradient-to-br from-indigo-50/50 to-white">
          <CardContent className="flex items-center gap-4 p-5">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-indigo-600 text-white">
              <Award className="h-5 w-5" />
            </div>
            <div>
              <p className="text-xs font-medium text-slate-500">
                Điểm trung bình
              </p>
              <p className="mt-0.5 text-2xl font-bold text-slate-900">
                {stats?.average_overall_band !== null &&
                stats?.average_overall_band !== undefined
                  ? `Band ${formatBand(stats.average_overall_band)}`
                  : "—"}
              </p>
              <p className="text-[10px] text-amber-700">
                Điểm tham khảo
              </p>
            </div>
          </CardContent>
        </Card>
      </section>

      {/* 4-Skill Band Overview */}
      <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {SKILL_CARDS.map((sc) => {
          const Icon = sc.icon;
          const val = stats?.skill_averages?.[sc.key] ?? null;
          const pct = val !== null ? Math.min(100, (val / 9) * 100) : 0;

          return (
            <Card key={sc.key}>
              <CardContent className="space-y-3 p-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2.5">
                    <div
                      className={`flex h-9 w-9 items-center justify-center rounded-xl border ${sc.accent}`}
                    >
                      <Icon className="h-4 w-4" />
                    </div>
                    <span className="text-sm font-semibold text-slate-800">
                      {sc.label}
                    </span>
                  </div>
                  <span className="text-lg font-bold text-slate-900">
                    {val !== null ? formatBand(val) : "—"}
                  </span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                  <div
                    className={`h-full rounded-full transition-all ${sc.bar}`}
                    style={{ width: `${pct}%` }}
                  />
                </div>
              </CardContent>
            </Card>
          );
        })}
      </section>

      {/* Band Score Trend Chart */}
      {trend.length > 0 && (
        <Card>
          <CardHeader className="pb-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <CardTitle className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                <TrendingUp className="h-4 w-4 text-indigo-600" />
                <span>Biểu đồ xu hướng Band Score ({trend.length} bài gần nhất)</span>
              </CardTitle>
              <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
                <span className="inline-flex items-center gap-1">
                  <span className="h-2 w-2 rounded-full bg-blue-500" /> Reading
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="h-2 w-2 rounded-full bg-purple-500" /> Listening
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="h-2 w-2 rounded-full bg-amber-500" /> Writing
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="h-2 w-2 rounded-full bg-emerald-500" /> Speaking
                </span>
              </div>
            </div>
          </CardHeader>
          <CardContent>
            <div className="flex items-end gap-2 overflow-x-auto pb-2 pt-4">
              {trend.slice(-14).map((pt) => {
                const heightPct = Math.max(
                  12,
                  Math.min(100, Math.round((pt.band_score / 9) * 100))
                );
                const barColor =
                  SKILL_BAR_COLOR[pt.skill] || "bg-indigo-500";
                const shortDate = new Date(pt.completed_at).toLocaleDateString(
                  undefined,
                  { month: "short", day: "numeric" }
                );

                return (
                  <Link
                    key={pt.session_id}
                    href={`/exam/${pt.skill}/${pt.session_id}`}
                    title={`${pt.test_title} (${pt.skill.toUpperCase()}) — Band ${formatBand(
                      pt.band_score
                    )}`}
                    className="group flex min-w-[46px] flex-1 flex-col items-center gap-1.5"
                  >
                    <span className="text-xs font-bold text-slate-800 group-hover:text-indigo-600">
                      {formatBand(pt.band_score)}
                    </span>
                    <div className="flex h-28 w-full max-w-[34px] items-end rounded-lg bg-slate-100 p-1">
                      <div
                        className={`w-full rounded-md transition-all group-hover:opacity-85 ${barColor}`}
                        style={{ height: `${heightPct}%` }}
                      />
                    </div>
                    <span className="text-[10px] font-medium text-slate-400">
                      {shortDate}
                    </span>
                  </Link>
                );
              })}
            </div>
          </CardContent>
        </Card>
      )}

      {error && (
        <div className="flex items-center justify-between gap-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
          <div className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0 text-rose-600" />
            <span>{error}</span>
          </div>
          <Button
            variant="outline"
            size="sm"
            onClick={() => void loadData()}
            className="border-rose-200 text-rose-700 hover:bg-rose-100"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Thử lại
          </Button>
        </div>
      )}

      {/* Filter Bar */}
      <section className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-3.5 shadow-sm">
        <div className="flex flex-wrap items-center gap-1.5">
          {SKILL_FILTERS.map((sf) => (
            <button
              key={sf.value || "all"}
              type="button"
              onClick={() => {
                setSkillFilter(sf.value);
                setPage(1);
              }}
              className={`rounded-full border px-3 py-1 text-xs font-medium transition ${
                skillFilter === sf.value
                  ? "border-indigo-600 bg-indigo-600 text-white"
                  : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
              }`}
            >
              {sf.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <select
            aria-label="Lọc trạng thái"
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value);
              setPage(1);
            }}
            className="h-8 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 focus:border-indigo-500 focus:outline-none"
          >
            {STATUS_FILTERS.map((st) => (
              <option key={st.value || "all"} value={st.value}>
                {st.label}
              </option>
            ))}
          </select>
        </div>
      </section>

      {/* Personal Sessions Table */}
      <Card className="overflow-hidden">
        {loading ? (
          <div className="flex items-center justify-center gap-2.5 py-14 text-sm text-slate-500">
            <Loader2 className="h-4 w-4 animate-spin" />
            <span>Đang tải lịch sử thi...</span>
          </div>
        ) : items.length === 0 ? (
          <div className="px-6 py-14 text-center">
            <p className="text-sm font-semibold text-slate-800">
              Chưa có phiên luyện thi nào phù hợp
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Hãy chọn một đề thi từ Thư viện đề thi để bắt đầu.
            </p>
            <Button asChild className="mt-5">
              <Link href="/">
                <span>Đi tới Thư viện đề thi</span>
                <ArrowRight className="h-4 w-4" />
              </Link>
            </Button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
              <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-5 py-3.5">Đề thi &amp; Kỹ năng</th>
                  <th className="px-5 py-3.5">Trạng thái</th>
                  <th className="px-5 py-3.5">Điểm tham khảo</th>
                  <th className="px-5 py-3.5">Thời gian</th>
                  <th className="px-5 py-3.5 text-right">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 bg-white">
                {items.map((s) => {
                  const isDone =
                    s.is_locked ||
                    s.status === "COMPLETED" ||
                    s.status === "MANUAL_REVIEW";

                  return (
                    <tr
                      key={s.id}
                      className="transition-colors hover:bg-slate-50/70"
                    >
                      <td className="px-5 py-4">
                        <div className="flex items-center gap-3">
                          <SkillBadge skill={s.skill} />
                          <div>
                            <p className="font-medium text-slate-900">
                              {s.test_title}
                            </p>
                            <p className="text-xs text-slate-500">
                              {s.test_format === "academic"
                                ? "Academic"
                                : "General Training"}
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="px-5 py-4">
                        <div className="space-y-1">
                          <StatusBadge status={s.status} />
                          {s.status === "NEEDS_RETRY" && s.retry_count > 0 && (
                            <p className="text-[11px] text-amber-700">
                              Retry #{s.retry_count}
                            </p>
                          )}
                        </div>
                      </td>
                      <td className="px-5 py-4">
                        {s.band_score !== null ? (
                          <div>
                            <p className="font-bold text-slate-900">
                              Band {formatBand(s.band_score)}
                            </p>
                            <p className="text-[11px] text-amber-700">
                              {s.score_label?.startsWith("Mô phỏng") ? "Mô phỏng" : "Điểm tham khảo"}
                            </p>
                          </div>
                        ) : (
                          <span className="text-xs text-slate-400">
                            {isDone ? "Đang xử lý" : "Chưa nộp bài"}
                          </span>
                        )}
                      </td>
                      <td className="px-5 py-4 text-xs text-slate-500">
                        {formatDateTime(s.submitted_at || s.started_at || s.created_at)}
                      </td>
                      <td className="px-5 py-4 text-right">
                        <Button asChild variant="outline" size="sm">
                          <Link href={`/exam/${s.skill}/${s.id}`}>
                            <span>{isDone ? "Xem báo cáo" : "Tiếp tục"}</span>
                            <ArrowRight className="h-3.5 w-3.5" />
                          </Link>
                        </Button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {/* Pagination */}
      {totalPages > 1 && (
        <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-white px-4 py-3 shadow-sm">
          <p className="text-xs text-slate-500">
            Trang <strong className="text-slate-900">{page}</strong> /{" "}
            {totalPages} ({total} phiên thi)
          </p>
          <div className="flex items-center gap-1.5">
            <Button
              variant="outline"
              size="sm"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
            >
              <ChevronLeft className="h-4 w-4" />
              Trước
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={page >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            >
              Sau
              <ChevronRight className="h-4 w-4" />
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
