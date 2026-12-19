"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  Clock,
  Eye,
  FileJson,
  FolderHeart,
  HelpCircle,
  Loader2,
  Lock,
  LogIn,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  Send,
  Trash2,
  UserPlus,
} from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import {
  createSession,
  deleteMyMaterial,
  getMyMaterial,
  listMyMaterials,
  submitMaterialForReview,
  withdrawMaterialReview,
} from "@/lib/api";
import type { AdminMaterialDetail, LibraryMaterialItem } from "@/types/ielts";
import {
  LevelBadge,
  ReviewStatusBadge,
  SkillBadge,
} from "@/components/Badges";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardFooter, CardHeader } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { MaterialFormModal } from "@/components/admin/MaterialFormModal";
import { JsonImportModal } from "@/components/admin/JsonImportModal";
import { MaterialPreviewModal } from "@/components/admin/MaterialPreviewModal";

const SKILL_FILTERS = [
  { value: "", label: "Tất cả" },
  { value: "reading", label: "Reading" },
  { value: "listening", label: "Listening" },
  { value: "writing", label: "Writing" },
  { value: "speaking", label: "Speaking" },
];

export default function MyMaterialsPage() {
  const router = useRouter();
  const { user, loading: authLoading } = useAuth();

  const [materials, setMaterials] = useState<LibraryMaterialItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [skillFilter, setSkillFilter] = useState("");
  const [startingId, setStartingId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [withdrawingId, setWithdrawingId] = useState<string | null>(null);
  const [submitTarget, setSubmitTarget] = useState<LibraryMaterialItem | null>(
    null
  );
  const [submittingReview, setSubmittingReview] = useState(false);

  // Modals
  const [formOpen, setFormOpen] = useState(false);
  const [editingMaterial, setEditingMaterial] =
    useState<AdminMaterialDetail | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [previewMaterial, setPreviewMaterial] =
    useState<AdminMaterialDetail | null>(null);
  const [previewOpen, setPreviewOpen] = useState(false);

  const loadMaterials = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    setError(null);
    try {
      const data = await listMyMaterials({
        q: search.trim() || undefined,
        skill: skillFilter || undefined,
      });
      setMaterials(data);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Không thể tải danh sách tài liệu cá nhân."
      );
    } finally {
      setLoading(false);
    }
  }, [user, search, skillFilter]);

  useEffect(() => {
    if (authLoading) return;
    if (!user) {
      setLoading(false);
      return;
    }
    const timer = setTimeout(() => {
      void loadMaterials();
    }, 200);
    return () => clearTimeout(timer);
  }, [authLoading, user, loadMaterials]);

  const handleStartExam = async (item: LibraryMaterialItem) => {
    setStartingId(item.id);
    setError(null);
    try {
      const session = await createSession(item.id);
      const routeSkill = item.skill === "full_test" ? "reading" : item.skill;
      router.push(`/exam/${routeSkill}/${session.id}`);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Không thể bắt đầu phiên thi."
      );
    } finally {
      setStartingId(null);
    }
  };

  const handleEdit = async (id: string) => {
    setError(null);
    try {
      const detail = await getMyMaterial(id);
      setEditingMaterial(detail);
      setFormOpen(true);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Không thể tải chi tiết tài liệu."
      );
    }
  };

  const handlePreview = async (id: string) => {
    setError(null);
    try {
      const detail = await getMyMaterial(id);
      setPreviewMaterial(detail);
      setPreviewOpen(true);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Không thể mở xem trước tài liệu."
      );
    }
  };

  const handleDelete = async (item: LibraryMaterialItem) => {
    const confirmed = window.confirm(
      `Bạn có chắc muốn xóa tài liệu "${item.title}"?`
    );
    if (!confirmed) return;

    setDeletingId(item.id);
    setError(null);
    try {
      await deleteMyMaterial(item.id);
      setMaterials((prev) => prev.filter((m) => m.id !== item.id));
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Không thể xóa tài liệu."
      );
    } finally {
      setDeletingId(null);
    }
  };

  const handleConfirmSubmitReview = async () => {
    if (!submitTarget) return;
    setSubmittingReview(true);
    setError(null);
    try {
      const updated = await submitMaterialForReview(submitTarget.id);
      setMaterials((prev) =>
        prev.map((m) => (m.id === updated.id ? { ...m, ...updated } : m))
      );
      setSubmitTarget(null);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Không thể gửi duyệt tài liệu. Hãy kiểm tra tài liệu đã đủ nội dung và câu hỏi."
      );
      setSubmitTarget(null);
    } finally {
      setSubmittingReview(false);
    }
  };

  const handleWithdrawReview = async (item: LibraryMaterialItem) => {
    setWithdrawingId(item.id);
    setError(null);
    try {
      const updated = await withdrawMaterialReview(item.id);
      setMaterials((prev) =>
        prev.map((m) => (m.id === updated.id ? { ...m, ...updated } : m))
      );
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Không thể rút yêu cầu duyệt tài liệu."
      );
    } finally {
      setWithdrawingId(null);
    }
  };

  if (authLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-10 w-64" />
        <Skeleton className="h-24 w-full rounded-2xl" />
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <Skeleton className="h-56 w-full rounded-xl" />
          <Skeleton className="h-56 w-full rounded-xl" />
          <Skeleton className="h-56 w-full rounded-xl" />
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="mx-auto max-w-lg py-12">
        <Card className="shadow-sm">
          <CardContent className="flex flex-col items-center px-6 py-10 text-center">
            <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-indigo-50 text-indigo-600">
              <FolderHeart className="h-7 w-7" />
            </div>
            <h1 className="mt-4 text-xl font-bold tracking-tight text-slate-900">
              Tài liệu của tôi
            </h1>
            <p className="mt-2 text-sm leading-relaxed text-slate-600">
              Đăng nhập để tự tạo, import JSON và luyện tập trên bộ đề riêng tư
              của riêng bạn.
            </p>
            <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
              <Button asChild>
                <Link href="/login?next=/my-materials">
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

  return (
    <div className="space-y-6">
      {/* Header */}
      <Link href="/import" className="action">Tạo đề từ PDF, Word, ảnh hoặc audio</Link>
      <section className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="inline-flex items-center gap-1.5 rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-xs font-medium text-amber-800">
            <Lock className="h-3 w-3" />
            <span>Kho đề cá nhân (Private)</span>
          </div>
          <h1 className="mt-2 text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
            Tài liệu của tôi
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Tự tạo đề Reading, Listening, Writing, Speaking hoặc import nhanh từ
            JSON để tự luyện thi.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <Button variant="outline" onClick={() => setImportOpen(true)}>
            <FileJson className="h-4 w-4" />
            Import JSON
          </Button>
          <Button
            onClick={() => {
              setEditingMaterial(null);
              setFormOpen(true);
            }}
          >
            <Plus className="h-4 w-4" />
            Tạo tài liệu mới
          </Button>
        </div>
      </section>

      {/* Search & Skill Filters */}
      <section className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:flex-row sm:items-center sm:justify-between">
        <div className="relative flex-1 max-w-md">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Tìm trong tài liệu của tôi..."
            className="pl-9"
          />
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {SKILL_FILTERS.map((sf) => (
            <button
              key={sf.value || "all"}
              type="button"
              onClick={() => setSkillFilter(sf.value)}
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
      </section>

      {error && (
        <div className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
          <AlertCircle className="h-4 w-4 shrink-0 text-rose-600" />
          <span>{error}</span>
        </div>
      )}

      {/* Materials Grid */}
      {loading ? (
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 3 }).map((_, i) => (
            <Skeleton key={i} className="h-60 w-full rounded-xl" />
          ))}
        </div>
      ) : materials.length === 0 ? (
        <Card className="py-14 text-center">
          <CardContent className="flex flex-col items-center">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-100 text-slate-400">
              <FolderHeart className="h-6 w-6" />
            </div>
            <h2 className="mt-4 text-base font-semibold text-slate-900">
              Bạn chưa có tài liệu cá nhân nào
            </h2>
            <p className="mt-1 max-w-md text-sm text-slate-500">
              Tạo đề thi đầu tiên của riêng bạn hoặc import nhanh bằng JSON để
              bắt đầu luyện tập.
            </p>
            <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
              <Button
                onClick={() => {
                  setEditingMaterial(null);
                  setFormOpen(true);
                }}
              >
                <Plus className="h-4 w-4" />
                Tạo tài liệu mới
              </Button>
              <Button variant="outline" onClick={() => setImportOpen(true)}>
                <FileJson className="h-4 w-4" />
                Import JSON
              </Button>
            </div>
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {materials.map((item) => {
            const isStarting = startingId === item.id;
            const isDeleting = deletingId === item.id;
            const isWithdrawing = withdrawingId === item.id;
            const reviewStatus = item.review_status || "draft";
            const isPending = reviewStatus === "pending_review";
            const canSubmit =
              reviewStatus === "draft" || reviewStatus === "rejected";

            return (
              <Card
                key={item.id}
                className="flex flex-col justify-between transition hover:border-slate-300 hover:shadow-md"
              >
                <div>
                  <CardHeader className="pb-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <SkillBadge skill={item.skill} />
                        <ReviewStatusBadge status={reviewStatus} />
                      </div>
                      <LevelBadge
                        level={item.level}
                        bandRange={item.band_range}
                      />
                    </div>

                    <h2 className="mt-2.5 line-clamp-2 text-base font-semibold text-slate-900">
                      {item.title}
                    </h2>
                    <p className="line-clamp-2 text-xs text-slate-500">
                      {item.description || "Không có mô tả"}
                    </p>
                  </CardHeader>

                  <CardContent className="space-y-3 pb-4">
                    <div className="flex flex-wrap items-center gap-3 text-xs text-slate-500">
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
                    </div>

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

                    {/* Rejection feedback alert */}
                    {reviewStatus === "rejected" && item.rejection_reason && (
                      <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">
                        <div className="flex items-center gap-1.5 font-semibold text-rose-900">
                          <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-rose-600" />
                          <span>Lý do từ chối từ Admin</span>
                        </div>
                        <p className="mt-1 leading-relaxed text-rose-700">
                          {item.rejection_reason}
                        </p>
                      </div>
                    )}

                    {/* Pending lock hint */}
                    {isPending && (
                      <p className="rounded-lg border border-amber-200/80 bg-amber-50/70 px-2.5 py-1.5 text-[11px] text-amber-800">
                        Đang chờ duyệt — hãy rút yêu cầu trước khi sửa/xóa.
                      </p>
                    )}
                  </CardContent>
                </div>

                <CardFooter className="flex flex-col gap-2 border-t border-slate-100 pt-4">
                  <Button
                    disabled={isStarting}
                    onClick={() => void handleStartExam(item)}
                    className="w-full"
                  >
                    {isStarting ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        Đang mở phòng thi...
                      </>
                    ) : (
                      <>
                        <span>Vào thi ngay</span>
                        <ArrowRight className="h-4 w-4" />
                      </>
                    )}
                  </Button>

                  {canSubmit && (
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => setSubmitTarget(item)}
                      className="w-full border-indigo-200 bg-indigo-50/50 text-indigo-700 hover:bg-indigo-100/70 hover:text-indigo-800"
                    >
                      <Send className="h-3.5 w-3.5" />
                      Gửi duyệt xuất bản
                    </Button>
                  )}

                  {isPending && (
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={isWithdrawing}
                      onClick={() => void handleWithdrawReview(item)}
                      className="w-full border-amber-200 bg-amber-50/60 text-amber-800 hover:bg-amber-100/70"
                    >
                      {isWithdrawing ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <RotateCcw className="h-3.5 w-3.5" />
                      )}
                      Rút yêu cầu
                    </Button>
                  )}

                  <div className="grid w-full grid-cols-3 gap-1.5">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => void handlePreview(item.id)}
                    >
                      <Eye className="h-3.5 w-3.5" />
                      Xem trước
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={isPending}
                      title={
                        isPending
                          ? "Đang chờ duyệt — hãy rút yêu cầu trước khi sửa/xóa"
                          : undefined
                      }
                      onClick={() => void handleEdit(item.id)}
                    >
                      <Pencil className="h-3.5 w-3.5" />
                      Sửa
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={isPending || isDeleting}
                      title={
                        isPending
                          ? "Đang chờ duyệt — hãy rút yêu cầu trước khi sửa/xóa"
                          : undefined
                      }
                      onClick={() => void handleDelete(item)}
                      className="text-rose-600 hover:border-rose-200 hover:bg-rose-50 hover:text-rose-700"
                    >
                      {isDeleting ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Trash2 className="h-3.5 w-3.5" />
                      )}
                      Xóa
                    </Button>
                  </div>
                </CardFooter>
              </Card>
            );
          })}
        </div>
      )}

      {/* Reused Modals in User Mode */}
      <MaterialFormModal
        open={formOpen}
        onOpenChange={setFormOpen}
        editingMaterial={editingMaterial}
        onSaved={() => void loadMaterials()}
        mode="user"
      />

      <JsonImportModal
        open={importOpen}
        onOpenChange={setImportOpen}
        onImported={() => void loadMaterials()}
        mode="user"
      />

      <MaterialPreviewModal
        open={previewOpen}
        onOpenChange={setPreviewOpen}
        material={previewMaterial}
      />

      {/* Submit for Review Confirmation Dialog */}
      <Dialog
        open={Boolean(submitTarget)}
        onOpenChange={(open) => {
          if (!open && !submittingReview) setSubmitTarget(null);
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Gửi duyệt xuất bản lên Thư viện chung?</DialogTitle>
            <DialogDescription>
              Tài liệu{" "}
              <strong className="text-slate-900">{submitTarget?.title}</strong>{" "}
              sẽ được gửi tới hàng đợi kiểm duyệt của Admin. Trong thời gian chờ
              duyệt, bạn sẽ không thể chỉnh sửa hoặc xóa tài liệu (trừ khi rút
              yêu cầu).
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              variant="outline"
              disabled={submittingReview}
              onClick={() => setSubmitTarget(null)}
            >
              Hủy
            </Button>
            <Button
              disabled={submittingReview}
              onClick={() => void handleConfirmSubmitReview()}
            >
              {submittingReview ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Đang gửi...
                </>
              ) : (
                <>
                  <Send className="h-4 w-4" />
                  Xác nhận gửi duyệt
                </>
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
