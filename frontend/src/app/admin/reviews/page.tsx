"use client";

import { useCallback, useEffect, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  Clock,
  Eye,
  Loader2,
  RefreshCw,
  ShieldCheck,
  XCircle,
} from "lucide-react";
import { AdminGuard } from "@/components/AdminGuard";
import {
  approveAdminReview,
  getAdminMaterial,
  listAdminReviews,
  rejectAdminReview,
} from "@/lib/api";
import type { AdminMaterialDetail, LibraryMaterialItem } from "@/types/ielts";
import {
  LevelBadge,
  SkillBadge,
  formatDateTime,
} from "@/components/Badges";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { MaterialPreviewModal } from "@/components/admin/MaterialPreviewModal";

const SKILL_FILTERS = [
  { value: "", label: "Tất cả" },
  { value: "reading", label: "Reading" },
  { value: "listening", label: "Listening" },
  { value: "writing", label: "Writing" },
  { value: "speaking", label: "Speaking" },
];

const PAGE_SIZE = 15;

function AdminReviewsContent() {
  const [items, setItems] = useState<LibraryMaterialItem[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [skillFilter, setSkillFilter] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  // Preview Modal
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewMaterial, setPreviewMaterial] =
    useState<AdminMaterialDetail | null>(null);

  // Approve Dialog
  const [approveTarget, setApproveTarget] =
    useState<LibraryMaterialItem | null>(null);
  const [markOfficial, setMarkOfficial] = useState(false);
  const [approving, setApproving] = useState(false);

  // Reject Dialog
  const [rejectTarget, setRejectTarget] = useState<LibraryMaterialItem | null>(
    null
  );
  const [rejectReason, setRejectReason] = useState("");
  const [rejecting, setRejecting] = useState(false);

  const loadQueue = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await listAdminReviews({
        skill: skillFilter || undefined,
        page,
        page_size: PAGE_SIZE,
      });
      setItems(res.items || []);
      setTotal(res.total || 0);
      setTotalPages(Math.max(1, res.total_pages || 1));
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Không thể tải danh sách tài liệu chờ duyệt."
      );
    } finally {
      setLoading(false);
    }
  }, [skillFilter, page]);

  useEffect(() => {
    void loadQueue();
  }, [loadQueue]);

  const handleOpenPreview = async (item: LibraryMaterialItem) => {
    setPreviewOpen(true);
    setPreviewLoading(true);
    setPreviewMaterial(null);
    try {
      const detail = await getAdminMaterial(item.id);
      setPreviewMaterial(detail);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Không thể mở xem trước tài liệu."
      );
      setPreviewOpen(false);
    } finally {
      setPreviewLoading(false);
    }
  };

  const handleConfirmApprove = async () => {
    if (!approveTarget) return;
    setApproving(true);
    setError(null);
    try {
      await approveAdminReview(approveTarget.id, markOfficial);
      setToast(
        `Đã duyệt xuất bản "${approveTarget.title}"${
          markOfficial ? " (Official)" : ""
        }.`
      );
      setApproveTarget(null);
      setMarkOfficial(false);
      await loadQueue();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Không thể duyệt tài liệu."
      );
    } finally {
      setApproving(false);
    }
  };

  const handleConfirmReject = async () => {
    if (!rejectTarget || !rejectReason.trim()) return;
    setRejecting(true);
    setError(null);
    try {
      await rejectAdminReview(rejectTarget.id, rejectReason.trim());
      setToast(`Đã từ chối "${rejectTarget.title}" và gửi lý do tới tác giả.`);
      setRejectTarget(null);
      setRejectReason("");
      await loadQueue();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Không thể từ chối tài liệu."
      );
    } finally {
      setRejecting(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <section className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-xs font-semibold text-amber-800">
              <ClipboardCheck className="h-3.5 w-3.5" />
              Hàng đợi kiểm duyệt
            </span>
            <span className="rounded-full border border-slate-200 bg-white px-2.5 py-0.5 text-xs font-semibold text-slate-700">
              {total} đang chờ duyệt
            </span>
          </div>
          <h1 className="mt-2 text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
            Duyệt tài liệu cộng đồng
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Xem trước nội dung, phê duyệt xuất bản lên Thư viện chung hoặc gửi
            phản hồi từ chối cho tác giả.
          </p>
        </div>

        <Button
          variant="outline"
          size="sm"
          onClick={() => void loadQueue()}
          disabled={loading}
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          Làm mới
        </Button>
      </section>

      {/* Skill Filter Pills */}
      <section className="flex flex-wrap items-center gap-1.5 rounded-2xl border border-slate-200 bg-white p-3.5 shadow-sm">
        <span className="mr-1 text-xs font-semibold uppercase tracking-wider text-slate-400">
          Kỹ năng
        </span>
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
      </section>

      {toast && (
        <div className="flex items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
            <span>{toast}</span>
          </div>
          <button
            type="button"
            onClick={() => setToast(null)}
            className="text-xs font-medium text-emerald-700 underline"
          >
            Đóng
          </button>
        </div>
      )}

      {error && (
        <div className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
          <AlertCircle className="h-4 w-4 shrink-0 text-rose-600" />
          <span>{error}</span>
        </div>
      )}

      {/* Pending Queue Table */}
      <Card className="overflow-hidden">
        {loading ? (
          <div className="flex items-center justify-center gap-2.5 py-14 text-sm text-slate-500">
            <Loader2 className="h-4 w-4 animate-spin" />
            <span>Đang tải hàng đợi kiểm duyệt...</span>
          </div>
        ) : items.length === 0 ? (
          <div className="px-6 py-14 text-center">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-600">
              <CheckCircle2 className="h-6 w-6" />
            </div>
            <p className="mt-3 text-sm font-semibold text-slate-900">
              Không có tài liệu nào đang chờ duyệt
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Tất cả yêu cầu xuất bản đều đã được xử lý.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
              <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-5 py-3.5">Tài liệu</th>
                  <th className="px-4 py-3.5">Tác giả</th>
                  <th className="px-4 py-3.5">Kỹ năng &amp; Trình độ</th>
                  <th className="px-4 py-3.5">Thời gian gửi</th>
                  <th className="px-5 py-3.5 text-right">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 bg-white">
                {items.map((item) => (
                  <tr
                    key={item.id}
                    className="transition-colors hover:bg-slate-50/70"
                  >
                    <td className="max-w-xs px-5 py-4">
                      <p className="font-semibold text-slate-900">
                        {item.title}
                      </p>
                      <p className="mt-0.5 line-clamp-1 text-xs text-slate-500">
                        {item.description || item.exam_type}
                      </p>
                    </td>

                    <td className="px-4 py-4">
                      <p className="text-sm font-medium text-slate-800">
                        {item.owner_name || "Người dùng"}
                      </p>
                      {item.owner_email && (
                        <p className="text-xs text-slate-500">
                          {item.owner_email}
                        </p>
                      )}
                    </td>

                    <td className="px-4 py-4">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <SkillBadge skill={item.skill} />
                        <LevelBadge
                          level={item.level}
                          bandRange={item.band_range}
                        />
                      </div>
                    </td>

                    <td className="px-4 py-4 text-xs text-slate-500">
                      <span className="inline-flex items-center gap-1">
                        <Clock className="h-3.5 w-3.5 text-slate-400" />
                        {formatDateTime(item.submitted_at)}
                      </span>
                    </td>

                    <td className="px-5 py-4 text-right">
                      <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => void handleOpenPreview(item)}
                        >
                          <Eye className="h-3.5 w-3.5" />
                          Xem trước
                        </Button>
                        <Button
                          size="sm"
                          onClick={() => {
                            setApproveTarget(item);
                            setMarkOfficial(false);
                          }}
                          className="bg-emerald-600 text-white hover:bg-emerald-700"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          Duyệt xuất bản
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => {
                            setRejectTarget(item);
                            setRejectReason("");
                          }}
                          className="border-rose-200 text-rose-700 hover:bg-rose-50 hover:text-rose-800"
                        >
                          <XCircle className="h-3.5 w-3.5" />
                          Từ chối
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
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
            {totalPages}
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

      {/* Preview Modal */}
      <MaterialPreviewModal
        open={previewOpen}
        onOpenChange={setPreviewOpen}
        material={previewMaterial}
        loading={previewLoading}
      />

      {/* Approve Confirmation Dialog */}
      <Dialog
        open={Boolean(approveTarget)}
        onOpenChange={(open) => {
          if (!open && !approving) setApproveTarget(null);
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Phê duyệt &amp; Xuất bản tài liệu</DialogTitle>
            <DialogDescription>
              Tài liệu{" "}
              <strong className="text-slate-900">{approveTarget?.title}</strong>{" "}
              sẽ được chuyển sang công khai trên Thư viện đề thi.
            </DialogDescription>
          </DialogHeader>

          <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-indigo-200 bg-indigo-50/50 p-3.5 text-sm">
            <input
              type="checkbox"
              checked={markOfficial}
              onChange={(e) => setMarkOfficial(e.target.checked)}
              className="mt-0.5 h-4 w-4 rounded border-slate-300 accent-indigo-600"
            />
            <div>
              <span className="inline-flex items-center gap-1.5 font-semibold text-indigo-900">
                <ShieldCheck className="h-4 w-4 text-indigo-600" />
                Gắn nhãn Official (Đề chuẩn hệ thống)
              </span>
              <p className="mt-0.5 text-xs text-indigo-700/90">
                Tài liệu sẽ hiển thị nhãn Official và xuất hiện trong bộ lọc
                &ldquo;Chính thức&rdquo;.
              </p>
            </div>
          </label>

          <DialogFooter>
            <Button
              variant="outline"
              disabled={approving}
              onClick={() => setApproveTarget(null)}
            >
              Hủy
            </Button>
            <Button
              disabled={approving}
              onClick={() => void handleConfirmApprove()}
              className="bg-emerald-600 hover:bg-emerald-700"
            >
              {approving ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Đang duyệt...
                </>
              ) : (
                <>
                  <CheckCircle2 className="h-4 w-4" />
                  Xác nhận duyệt xuất bản
                </>
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Reject Reason Dialog */}
      <Dialog
        open={Boolean(rejectTarget)}
        onOpenChange={(open) => {
          if (!open && !rejecting) setRejectTarget(null);
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Từ chối yêu cầu xuất bản</DialogTitle>
            <DialogDescription>
              Vui lòng nhập lý do từ chối cho{" "}
              <strong className="text-slate-900">{rejectTarget?.title}</strong>{" "}
              để tác giả biết cần chỉnh sửa nội dung gì trước khi gửi lại.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-1.5">
            <label
              htmlFor="reject-reason"
              className="text-xs font-semibold text-slate-700"
            >
              Lý do từ chối <span className="text-rose-500">*</span>
            </label>
            <Textarea
              id="reject-reason"
              rows={4}
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              placeholder="VD: Đáp án câu 3 chưa chính xác theo đoạn văn 2; cần bổ sung giải thích chi tiết..."
              disabled={rejecting}
            />
          </div>

          <DialogFooter>
            <Button
              variant="outline"
              disabled={rejecting}
              onClick={() => setRejectTarget(null)}
            >
              Hủy
            </Button>
            <Button
              variant="destructive"
              disabled={rejecting || !rejectReason.trim()}
              onClick={() => void handleConfirmReject()}
            >
              {rejecting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Đang gửi...
                </>
              ) : (
                <>
                  <XCircle className="h-4 w-4" />
                  Xác nhận từ chối
                </>
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

export default function AdminReviewsPage() {
  return (
    <AdminGuard>
      <AdminReviewsContent />
    </AdminGuard>
  );
}
