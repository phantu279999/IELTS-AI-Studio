"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  AlertCircle,
  ArrowRight,
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Clock,
  Filter,
  Headphones, Mic, PenLine, Layers, GraduationCap,
  Flame,
  HelpCircle,
  Loader2,
  RefreshCw,
  RotateCcw,
  Search,
  SlidersHorizontal,
  X,
} from "lucide-react";
import { createSession, listLibraryMaterials } from "@/lib/api";
import { useAuth } from "@/contexts/AuthContext";
import type {
  LibraryFacets,
  LibraryMaterialItem,
  LibraryScope,
  LibrarySortOption,
} from "@/types/ielts";
import { LevelBadge, SkillBadge, formatBand } from "@/components/Badges";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardFooter, CardHeader } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";

const SKILL_OPTIONS = [
  { value: "", label: "Tất cả kỹ năng" },
  { value: "reading", label: "Reading" },
  { value: "listening", label: "Listening" },
  { value: "writing", label: "Writing" },
  { value: "speaking", label: "Speaking" },
  { value: "full_test", label: "Full Test" },
];

const LEVEL_OPTIONS = ["A2", "B1", "B2", "C1", "4.0-5.5", "6.0-7.0", "7.5+"];

const EXAM_TYPE_OPTIONS = [
  "IELTS Academic",
  "IELTS General",
  "TOEIC",
  "General English",
];

const COMPLETION_OPTIONS = [
  { value: "", label: "Tất cả trạng thái" },
  { value: "not_started", label: "Chưa làm" },
  { value: "in_progress", label: "Đang làm" },
  { value: "completed", label: "Đã hoàn thành" },
];

const SORT_OPTIONS: Array<{ value: LibrarySortOption; label: string }> = [
  { value: "newest", label: "Mới nhất" },
  { value: "popular", label: "Phổ biến nhất" },
  { value: "difficulty_asc", label: "Độ khó tăng dần" },
  { value: "difficulty_desc", label: "Độ khó giảm dần" },
];

const SCOPE_OPTIONS: Array<{ value: LibraryScope; label: string }> = [
  { value: "all", label: "Tất cả" },
  { value: "official", label: "Chính thức (Official)" },
  { value: "mine", label: "Tài liệu của tôi" },
];

const PAGE_SIZE = 9;

function LibraryExplorerInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { user } = useAuth();

  const qParam = searchParams.get("q") || "";
  const skillParam = searchParams.get("skill") || "";
  const levelParam = searchParams.get("level") || "";
  const examTypeParam = searchParams.get("exam_type") || "";
  const topicParam = searchParams.get("topic") || "";
  const completionParam = searchParams.get("completion_status") || "";
  const scopeParam = (searchParams.get("scope") as LibraryScope) || "all";
  const sortParam = (searchParams.get("sort") as LibrarySortOption) || "newest";
  const pageParam = Math.max(1, Number(searchParams.get("page") || "1") || 1);

  const [searchInput, setSearchInput] = useState(qParam);
  const [items, setItems] = useState<LibraryMaterialItem[]>([]);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [facets, setFacets] = useState<LibraryFacets>({
    skill: {},
    level: {},
    exam_type: {},
    topic: {},
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [startingId, setStartingId] = useState<string | null>(null);

  useEffect(() => {
    setSearchInput(qParam);
  }, [qParam]);

  const updateParams = useCallback(
    (updates: Record<string, string | null>, resetPage = true) => {
      const next = new URLSearchParams(searchParams.toString());
      Object.entries(updates).forEach(([k, v]) => {
        if (!v) next.delete(k);
        else next.set(k, v);
      });
      if (resetPage) next.delete("page");
      const qs = next.toString();
      router.replace(qs ? `/?${qs}` : "/", { scroll: false });
    },
    [router, searchParams]
  );

  // Debounce search input -> URL `q`
  useEffect(() => {
    const timer = setTimeout(() => {
      if (searchInput.trim() !== qParam.trim()) {
        updateParams({ q: searchInput.trim() || null }, true);
      }
    }, 350);
    return () => clearTimeout(timer);
  }, [searchInput, qParam, updateParams]);

  const loadMaterials = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await listLibraryMaterials({
        q: qParam || undefined,
        skill: skillParam || undefined,
        level: levelParam || undefined,
        exam_type: examTypeParam || undefined,
        topic: topicParam || undefined,
        completion_status: completionParam || undefined,
        scope: user ? scopeParam : undefined,
        sort: sortParam,
        page: pageParam,
        page_size: PAGE_SIZE,
      });
      setItems(res.items || []);
      setTotal(res.total || 0);
      setTotalPages(Math.max(1, res.total_pages || 1));
      if (res.facets) setFacets(res.facets);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Không thể tải thư viện đề thi từ máy chủ."
      );
    } finally {
      setLoading(false);
    }
  }, [
    qParam,
    skillParam,
    levelParam,
    examTypeParam,
    topicParam,
    completionParam,
    scopeParam,
    user,
    sortParam,
    pageParam,
  ]);

  useEffect(() => {
    void loadMaterials();
  }, [loadMaterials]);

  const [examMode,setExamMode]=useState("exam");
  const handleStartTest = async (material: LibraryMaterialItem) => {
    if (!user) {
      const qs = searchParams.toString();
      const currentPath = qs ? `/?${qs}` : "/";
      router.push(`/login?next=${encodeURIComponent(currentPath)}`);
      return;
    }

    setStartingId(material.id);
    setError(null);
    try {
      const session = await createSession(material.id,undefined,true,examMode);
      const routeSkill =
        material.skill === "full_test" ? "reading" : material.skill;
      router.push(`/exam/${routeSkill}/${session.id}`);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Không thể khởi tạo phiên thi mới."
      );
    } finally {
      setStartingId(null);
    }
  };

  const clearAllFilters = () => {
    setSearchInput("");
    router.replace("/", { scroll: false });
  };

  const hasActiveFilters = Boolean(
    qParam ||
      skillParam ||
      levelParam ||
      examTypeParam ||
      topicParam ||
      completionParam ||
      (user && scopeParam !== "all")
  );

  const topicEntries = Object.entries(facets.topic || {}).sort(
    (a, b) => b[1] - a[1]
  );

  return (
    <div className="space-y-6">
      <section className="study-banner">
        <div>
          <strong className="eyebrow">THƯ VIỆN LUYỆN THI</strong>
          <h1>Hôm nay bạn muốn luyện gì?</h1>
          <p>Chọn một kỹ năng hoặc tiếp tục bài đang làm.</p>
          <div className="mt-4 flex flex-wrap gap-2">{["exam","practice","learn"].map((m,i)=><button key={m} className="soft" aria-pressed={examMode===m} onClick={()=>setExamMode(m)}>{["Thi có giờ","Luyện tự do","Học có gợi ý"][i]}</button>)}</div>
          <p className="mt-2 text-sm">{examMode==="exam"?"Hết giờ, máy chủ nộp bản đã đồng bộ gần nhất.":examMode==="learn"?"Không giới hạn giờ. Có gợi ý cho Reading và Listening.":"Tự chọn thời điểm nộp bài."}</p>
          <div className="flex flex-wrap gap-3 mt-4">
            <button className="action" onClick={()=>user ? updateParams({completion_status:"in_progress"},true) : router.push("/login")}>
              {user ? "Bài đang làm" : "Đăng nhập để lưu tiến độ"} <ArrowRight size={16}/>
            </button>
            <Link className="soft" href={user ? "/notebook" : "/vocabulary"}>{user ? "Ôn lỗi Writing" : "Học từ vựng"}</Link>
            {user&&<><Link href="/classroom" className="soft">Lớp học</Link><Link href="/plan" className="soft">Lộ trình hôm nay</Link><Link href="/rooms" className="soft">Phòng thi</Link></>}
            <Link className="soft" href="/demo">Xem bài chấm thử</Link>
          </div>
        </div>
      </section>
      <div className="skills">
        {SKILL_OPTIONS.map((opt,i)=>{
          const Icon=[Layers,BookOpen,Headphones,PenLine,Mic,GraduationCap][i];
          return <button key={opt.label} aria-pressed={skillParam===opt.value}
            onClick={()=>updateParams({skill:opt.value||null},true)}>
            <Icon size={19}/>{opt.label}
          </button>
        })}
      </div>
      {/* Search + Sort Bar */}
      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm space-y-4">
        <div className="flex flex-col gap-3 md:flex-row md:items-center">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <Input aria-label="Tìm đề thi"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Tìm tên đề, từ khóa hoặc chủ đề…"
              className="h-11 rounded-xl pl-10 pr-9 text-sm"
            />
            {searchInput && (
              <button
                type="button"
                onClick={() => {
                  setSearchInput("");
                  updateParams({ q: null }, true);
                }}
                className="absolute right-3 top-1/2 -translate-y-1/2 rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
                aria-label="Xóa tìm kiếm"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-600">
              <SlidersHorizontal className="h-3.5 w-3.5 text-slate-400" />
              <label htmlFor="library-sort" className="sr-only">
                Sắp xếp
              </label>
              <select
                id="library-sort"
                value={sortParam}
                onChange={(e) =>
                  updateParams({ sort: e.target.value }, true)
                }
                className="bg-transparent text-xs font-semibold text-slate-800 focus:outline-none"
              >
                {SORT_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            {hasActiveFilters && (
              <Button
                variant="outline"
                size="sm"
                onClick={clearAllFilters}
                className="h-9 rounded-xl text-xs"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Xóa bộ lọc
              </Button>
            )}
          </div>
        </div>

        <details open={Boolean(levelParam || topicParam || examTypeParam || completionParam || scopeParam !== "all")}>
          <summary className="cursor-pointer text-sm font-semibold text-indigo-700 mb-2">Bộ lọc nâng cao · Trình độ, chủ đề và trạng thái</summary>
        <div className="space-y-3 border-t border-slate-100 pt-3.5">
          {/* Scope pills (authenticated users only) */}
          {user && (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="mr-1 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Phạm vi
              </span>
              {SCOPE_OPTIONS.map((opt) => {
                const active = scopeParam === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() =>
                      updateParams(
                        { scope: opt.value === "all" ? null : opt.value },
                        true
                      )
                    }
                    className={`rounded-full border px-3 py-1 text-xs font-medium transition ${
                      active
                        ? "border-indigo-600 bg-indigo-600 text-white shadow-sm"
                        : "border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50"
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          )}

          {/* Level + Exam Type + Completion row */}
          <div className="flex flex-wrap items-center gap-2">
            {/* Level */}
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Trình độ
              </span>
              {LEVEL_OPTIONS.map((lvl) => {
                const active = levelParam === lvl;
                const count = facets.level?.[lvl];
                return (
                  <button
                    key={lvl}
                    type="button"
                    onClick={() =>
                      updateParams({ level: active ? null : lvl }, true)
                    }
                    className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-medium transition ${
                      active
                        ? "border-indigo-600 bg-indigo-50 text-indigo-700"
                        : "border-slate-200 bg-slate-50/80 text-slate-600 hover:bg-slate-100"
                    }`}
                  >
                    <span>{lvl}</span>
                    {count !== undefined && (
                      <span className="text-[10px] opacity-70">({count})</span>
                    )}
                  </button>
                );
              })}
            </div>

            <span className="hidden h-4 w-px bg-slate-200 sm:inline-block" />

            {/* Exam Type */}
            <select
              aria-label="Loại kỳ thi"
              value={examTypeParam}
              onChange={(e) =>
                updateParams({ exam_type: e.target.value || null }, true)
              }
              className="h-8 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 focus:border-indigo-500 focus:outline-none"
            >
              <option value="">Tất cả kỳ thi</option>
              {EXAM_TYPE_OPTIONS.map((et) => (
                <option key={et} value={et}>
                  {et}
                  {facets.exam_type?.[et] !== undefined
                    ? ` (${facets.exam_type[et]})`
                    : ""}
                </option>
              ))}
            </select>

            {/* Completion Status */}
            <select
              aria-label="Trạng thái làm bài"
              value={completionParam}
              onChange={(e) =>
                updateParams(
                  { completion_status: e.target.value || null },
                  true
                )
              }
              className="h-8 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 focus:border-indigo-500 focus:outline-none"
            >
              {COMPLETION_OPTIONS.map((c) => (
                <option key={c.value || "all"} value={c.value}>
                  {c.label}
                </option>
              ))}
            </select>
          </div>

          {/* Topic facet chips */}
          {topicEntries.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="mr-1 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Chủ đề
              </span>
              {topicEntries.slice(0, 10).map(([topic, count]) => {
                const active = topicParam === topic;
                return (
                  <button
                    key={topic}
                    type="button"
                    onClick={() =>
                      updateParams({ topic: active ? null : topic }, true)
                    }
                    className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition ${
                      active
                        ? "border-indigo-600 bg-indigo-50 text-indigo-700"
                        : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                    }`}
                  >
                    <span>#{topic}</span>
                    <span className="opacity-65">{count}</span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
        </details>
      </section>
      <h2 className="text-xl font-bold">{skillParam ? SKILL_OPTIONS.find(o=>o.value===skillParam)?.label : "Tất cả đề thi"} <span className="text-base font-normal text-slate-500">({total})</span></h2>

      {error && (
        <div className="flex items-center justify-between gap-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
          <div className="flex items-center gap-2.5">
            <AlertCircle className="h-4 w-4 shrink-0 text-rose-600" />
            <span>{error}</span>
          </div>
          <Button
            variant="outline"
            size="sm"
            onClick={() => void loadMaterials()}
            className="border-rose-200 text-rose-700 hover:bg-rose-100"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Thử lại
          </Button>
        </div>
      )}

      {/* Grid of Exam Cards / Skeletons / Empty State */}
      {loading ? (
        <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
          {Array.from({ length: 6 }).map((_, idx) => (
            <Card key={idx} className="flex flex-col justify-between">
              <CardHeader className="space-y-3">
                <div className="flex items-center justify-between">
                  <Skeleton className="h-5 w-20 rounded-full" />
                  <Skeleton className="h-5 w-24 rounded-full" />
                </div>
                <Skeleton className="h-5 w-3/4" />
                <Skeleton className="h-4 w-full" />
                <Skeleton className="h-4 w-2/3" />
              </CardHeader>
              <CardFooter className="border-t border-slate-100 pt-4">
                <Skeleton className="h-9 w-full rounded-lg" />
              </CardFooter>
            </Card>
          ))}
        </div>
      ) : items.length === 0 ? (
        <Card className="py-14 text-center">
          <CardContent className="flex flex-col items-center">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-100 text-slate-400">
              <BookOpen className="h-6 w-6" />
            </div>
            <h2 className="mt-4 text-base font-semibold text-slate-900">
              Không tìm thấy đề thi phù hợp
            </h2>
            <p className="mt-1 max-w-md text-sm text-slate-500">
              Thử thay đổi từ khóa tìm kiếm hoặc bỏ bớt các bộ lọc kỹ năng,
              trình độ và chủ đề.
            </p>
            {hasActiveFilters && (
              <Button onClick={clearAllFilters} className="mt-5">
                <RotateCcw className="h-4 w-4" />
                Xóa bộ lọc
              </Button>
            )}
          </CardContent>
        </Card>
      ) : (
        <>
          <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
            {items.map((item) => {
              const isStarting = startingId === item.id;
              const routeSkill =
                item.skill === "full_test" ? "reading" : item.skill;
              const isInProgress =
                Boolean(user) &&
                item.completion_status === "in_progress" &&
                Boolean(item.latest_session_id);
              const isCompleted =
                Boolean(user) &&
                item.completion_status === "completed" &&
                Boolean(item.latest_session_id);

              return (
                <Card
                  key={item.id}
                  className="flex flex-col justify-between transition-all hover:border-slate-300 hover:shadow-md"
                >
                  <div>
                    <CardHeader className="pb-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <SkillBadge skill={item.skill} />
                          {item.is_official ? (
                            <span className="inline-flex items-center rounded-full border border-indigo-200 bg-indigo-50 px-2 py-0.5 text-[10px] font-semibold text-indigo-700">
                              Official
                            </span>
                          ) : item.visibility === "private" || item.owner_id ? (
                            <span className="inline-flex items-center rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-700">
                              Cá nhân
                            </span>
                          ) : null}
                        </div>
                        <LevelBadge
                          level={item.level}
                          bandRange={item.band_range}
                        />
                      </div>

                      <h2 className="mt-2.5 line-clamp-2 text-base font-semibold leading-snug text-slate-900">
                        {item.title}
                      </h2>
                      <p className="line-clamp-2 text-sm leading-relaxed text-slate-500">
                        {item.description}
                      </p>
                    </CardHeader>

                    <CardContent className="space-y-3 pb-4">
                      {/* Exam type & metrics */}
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-slate-500">
                        <span className="font-medium text-slate-700">
                          {item.exam_type}
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <Clock className="h-3.5 w-3.5 text-slate-400" />
                          {item.duration_minutes} phút
                        </span>
                        {item.question_count > 0 && (
                          <span className="inline-flex items-center gap-1">
                            <HelpCircle className="h-3.5 w-3.5 text-slate-400" />
                            {item.question_count} câu
                          </span>
                        )}
                        <span className="inline-flex items-center gap-1">
                          <Flame className="h-3.5 w-3.5 text-amber-500" />
                          {item.popularity_count}
                        </span>
                      </div>

                      {/* Topic tags */}
                      {item.topic_tags && item.topic_tags.length > 0 && (
                        <div className="flex flex-wrap gap-1.5">
                          {item.topic_tags.slice(0, 3).map((tag) => (
                            <span
                              key={tag}
                              className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600"
                            >
                              #{tag}
                            </span>
                          ))}
                        </div>
                      )}

                      {/* Latest Band Score pill if completed */}
                      {isCompleted && item.latest_band_score !== null && (
                        <div className="flex items-center justify-between rounded-lg border border-emerald-200 bg-emerald-50/70 px-3 py-1.5 text-xs">
                          <span className="font-medium text-emerald-800">
                            AI Estimated Band
                          </span>
                          <span className="font-bold text-emerald-900">
                            {formatBand(item.latest_band_score)}
                          </span>
                        </div>
                      )}
                    </CardContent>
                  </div>

                  <CardFooter className="flex items-center gap-2 border-t border-slate-100 pt-4">
                    {isInProgress ? (
                      <Button asChild className="w-full">
                        <Link
                          href={`/exam/${routeSkill}/${item.latest_session_id}`}
                        >
                          <span>Tiếp tục</span>
                          <ArrowRight className="h-4 w-4" />
                        </Link>
                      </Button>
                    ) : isCompleted ? (
                      <>
                        <Button asChild variant="outline" className="flex-1">
                          <Link
                            href={`/exam/${routeSkill}/${item.latest_session_id}`}
                          >
                            Xem lại kết quả
                          </Link>
                        </Button>
                        <Button
                          disabled={isStarting}
                          onClick={() => void handleStartTest(item)}
                          className="shrink-0"
                        >
                          {isStarting ? (
                            <Loader2 className="h-4 w-4 animate-spin" />
                          ) : (
                            "Thi lại"
                          )}
                        </Button>
                      </>
                    ) : (
                      <Button
                        disabled={isStarting}
                        onClick={() => void handleStartTest(item)}
                        className="w-full"
                      >
                        {isStarting ? (
                          <>
                            <Loader2 className="h-4 w-4 animate-spin" />
                            <span>Đang mở phòng thi...</span>
                          </>
                        ) : (
                          <>
                            <span>Vào thi ngay</span>
                            <ArrowRight className="h-4 w-4" />
                          </>
                        )}
                      </Button>
                    )}
                  </CardFooter>
                </Card>
              );
            })}
          </div>

          {/* Pagination */}
          {totalPages > 1 && (
            <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-white px-4 py-3 shadow-sm">
              <p className="text-xs text-slate-500">
                Trang <strong className="text-slate-900">{pageParam}</strong> /{" "}
                {totalPages} ({total} đề thi)
              </p>
              <div className="flex items-center gap-1.5">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={pageParam <= 1}
                  onClick={() =>
                    updateParams({ page: String(pageParam - 1) }, false)
                  }
                >
                  <ChevronLeft className="h-4 w-4" />
                  Trước
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={pageParam >= totalPages}
                  onClick={() =>
                    updateParams({ page: String(pageParam + 1) }, false)
                  }
                >
                  Sau
                  <ChevronRight className="h-4 w-4" />
                </Button>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}

export default function LibraryHomePage() {
  return (
    <Suspense
      fallback={
        <div className="space-y-6">
          <Skeleton className="h-10 w-64" />
          <Skeleton className="h-32 w-full rounded-2xl" />
          <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
            {Array.from({ length: 6 }).map((_, i) => (
              <Skeleton key={i} className="h-64 w-full rounded-xl" />
            ))}
          </div>
        </div>
      }
    >
      <LibraryExplorerInner />
    </Suspense>
  );
}
