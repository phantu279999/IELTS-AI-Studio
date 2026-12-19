"use client";

import { useCallback, useEffect, useState } from "react";
import {
  AlertCircle,
  Clock,
  Eye,
  FileJson,
  FileStack,
  Pencil,
  Plus,
  Search,
  Trash2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { LevelBadge, SkillBadge } from "@/components/Badges";
import {
  deleteAdminMaterial,
  getAdminMaterial,
  listAdminMaterials,
  toggleMaterialPublish,
} from "@/lib/api";
import type {
  AdminMaterialDetail,
  LibraryMaterialItem,
  MaterialStatus,
} from "@/types/ielts";
import { AdminGuard } from "@/components/AdminGuard";
import { MaterialFormModal } from "@/components/admin/MaterialFormModal";
import { JsonImportModal } from "@/components/admin/JsonImportModal";
import { MaterialPreviewModal } from "@/components/admin/MaterialPreviewModal";

const SKILL_FILTERS = [
  { value: "", label: "Tất cả kỹ năng" },
  { value: "reading", label: "Reading" },
  { value: "listening", label: "Listening" },
  { value: "writing", label: "Writing" },
  { value: "speaking", label: "Speaking" },
  { value: "full_test", label: "Full Test" },
];

const STATUS_FILTERS = [
  { value: "", label: "Tất cả trạng thái" },
  { value: "published", label: "Published" },
  { value: "draft", label: "Draft" },
];

function AdminMaterialsContent() {
  const [materials, setMaterials] = useState<LibraryMaterialItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Filters
  const [searchInput, setSearchInput] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [skillFilter, setSkillFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");

  // Modals
  const [formOpen, setFormOpen] = useState(false);
  const [editingMaterial, setEditingMaterial] =
    useState<AdminMaterialDetail | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewMaterial, setPreviewMaterial] =
    useState<AdminMaterialDetail | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);

  // Row-level loading states
  const [togglingIds, setTogglingIds] = useState<Record<string, boolean>>({});
  const [deletingIds, setDeletingIds] = useState<Record<string, boolean>>({});

  useEffect(() => {
    const id = setTimeout(() => setDebouncedSearch(searchInput.trim()), 250);
    return () => clearTimeout(id);
  }, [searchInput]);

  const fetchMaterials = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const items = await listAdminMaterials({
        q: debouncedSearch || undefined,
        skill: skillFilter || undefined,
        status: statusFilter || undefined,
      });
      setMaterials(items);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Không thể tải danh sách tài liệu quản trị."
      );
    } finally {
      setLoading(false);
    }
  }, [debouncedSearch, skillFilter, statusFilter]);

  useEffect(() => {
    void fetchMaterials();
  }, [fetchMaterials]);

  const handleOpenCreate = () => {
    setEditingMaterial(null);
    setFormOpen(true);
  };

  const handleOpenEdit = async (itemId: string) => {
    setError(null);
    try {
      const detail = await getAdminMaterial(itemId);
      setEditingMaterial(detail);
      setFormOpen(true);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Không thể tải chi tiết tài liệu để chỉnh sửa."
      );
    }
  };

  const handleOpenPreview = async (itemId: string) => {
    setPreviewOpen(true);
    setPreviewLoading(true);
    setPreviewMaterial(null);
    try {
      const detail = await getAdminMaterial(itemId);
      setPreviewMaterial(detail);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Không thể tải bản xem trước tài liệu."
      );
      setPreviewOpen(false);
    } finally {
      setPreviewLoading(false);
    }
  };

  const handleTogglePublish = async (
    item: LibraryMaterialItem,
    nextChecked: boolean
  ) => {
    const nextStatus: MaterialStatus = nextChecked ? "published" : "draft";
    setTogglingIds((prev) => ({ ...prev, [item.id]: true }));
    setError(null);
    try {
      const updated = await toggleMaterialPublish(item.id, nextStatus);
      setMaterials((prev) =>
        prev.map((m) => (m.id === item.id ? { ...m, status: updated.status } : m))
      );
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Không thể cập nhật trạng thái xuất bản."
      );
    } finally {
      setTogglingIds((prev) => ({ ...prev, [item.id]: false }));
    }
  };

  const handleDelete = async (item: LibraryMaterialItem) => {
    const confirmed = window.confirm(
      `Bạn có chắc chắn muốn xóa tài liệu "${item.title}"? Hành động này không thể hoàn tác.`
    );
    if (!confirmed) return;

    setDeletingIds((prev) => ({ ...prev, [item.id]: true }));
    setError(null);
    try {
      await deleteAdminMaterial(item.id);
      setMaterials((prev) => prev.filter((m) => m.id !== item.id));
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Không thể xóa tài liệu."
      );
    } finally {
      setDeletingIds((prev) => ({ ...prev, [item.id]: false }));
    }
  };

  const publishedCount = materials.filter(
    (m) => m.status === "published"
  ).length;
  const draftCount = materials.filter((m) => m.status === "draft").length;

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      {/* Page Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Quản lý tài liệu & Đề thi
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Tạo mới, chỉnh sửa, import JSON hàng loạt, xem trước phòng thi và kiểm soát xuất bản.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <Button
            type="button"
            variant="outline"
            onClick={() => setImportOpen(true)}
          >
            <FileJson className="mr-1.5 h-4 w-4 text-indigo-600" />
            Import JSON
          </Button>
          <Button type="button" onClick={handleOpenCreate}>
            <Plus className="mr-1.5 h-4 w-4" />
            Tạo tài liệu mới
          </Button>
        </div>
      </div>

      {/* Summary KPI Strip */}
      <div className="grid gap-4 sm:grid-cols-3">
        <Card className="border-slate-200 bg-white shadow-sm">
          <CardContent className="flex items-center justify-between p-4">
            <div>
              <p className="text-xs font-medium text-slate-500">
                Tổng tài liệu hiển thị
              </p>
              <p className="mt-1 text-2xl font-bold text-slate-900">
                {materials.length}
              </p>
            </div>
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600">
              <FileStack className="h-5 w-5" />
            </div>
          </CardContent>
        </Card>

        <Card className="border-slate-200 bg-white shadow-sm">
          <CardContent className="flex items-center justify-between p-4">
            <div>
              <p className="text-xs font-medium text-slate-500">
                Đã xuất bản (Published)
              </p>
              <p className="mt-1 text-2xl font-bold text-emerald-700">
                {publishedCount}
              </p>
            </div>
            <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700">
              Live
            </span>
          </CardContent>
        </Card>

        <Card className="border-slate-200 bg-white shadow-sm">
          <CardContent className="flex items-center justify-between p-4">
            <div>
              <p className="text-xs font-medium text-slate-500">
                Bản nháp (Draft)
              </p>
              <p className="mt-1 text-2xl font-bold text-slate-700">
                {draftCount}
              </p>
            </div>
            <span className="rounded-full border border-slate-200 bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-600">
              Hidden
            </span>
          </CardContent>
        </Card>
      </div>

      {/* Search & Quick Filter Pills */}
      <Card className="border-slate-200 bg-white shadow-sm">
        <CardContent className="space-y-4 p-4">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <Input
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Tìm kiếm theo tiêu đề, mô tả hoặc chủ đề..."
              className="pl-9"
            />
          </div>

          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            {/* Skill Filter Pills */}
            <div className="flex flex-wrap items-center gap-1.5">
              {SKILL_FILTERS.map((sf) => {
                const active = skillFilter === sf.value;
                return (
                  <button
                    key={sf.value || "all"}
                    type="button"
                    onClick={() => setSkillFilter(sf.value)}
                    className={`rounded-full border px-3 py-1 text-xs font-medium transition ${
                      active
                        ? "border-indigo-600 bg-indigo-600 text-white shadow-sm"
                        : "border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:bg-slate-50"
                    }`}
                  >
                    {sf.label}
                  </button>
                );
              })}
            </div>

            {/* Status Filter Pills */}
            <div className="flex flex-wrap items-center gap-1.5">
              {STATUS_FILTERS.map((st) => {
                const active = statusFilter === st.value;
                return (
                  <button
                    key={st.value || "all-status"}
                    type="button"
                    onClick={() => setStatusFilter(st.value)}
                    className={`rounded-full border px-3 py-1 text-xs font-medium transition ${
                      active
                        ? "border-slate-900 bg-slate-900 text-white"
                        : "border-slate-200 bg-slate-50 text-slate-600 hover:border-slate-300 hover:bg-white"
                    }`}
                  >
                    {st.label}
                  </button>
                );
              })}
            </div>
          </div>
        </CardContent>
      </Card>

      {error && (
        <div className="flex items-center gap-2.5 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
          <AlertCircle className="h-4 w-4 shrink-0 text-rose-600" />
          <span>{error}</span>
        </div>
      )}

      {/* Materials Management Table */}
      <Card className="overflow-hidden border-slate-200 bg-white shadow-sm">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[820px] border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/80 text-xs font-semibold uppercase tracking-wider text-slate-500">
                <th className="px-5 py-3.5">Tài liệu</th>
                <th className="px-4 py-3.5">Kỹ năng</th>
                <th className="px-4 py-3.5">Trình độ</th>
                <th className="px-4 py-3.5">Loại kỳ thi</th>
                <th className="px-4 py-3.5">Thời lượng & Câu hỏi</th>
                <th className="px-4 py-3.5">Xuất bản</th>
                <th className="px-5 py-3.5 text-right">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                Array.from({ length: 5 }).map((_, idx) => (
                  <tr key={idx}>
                    <td className="px-5 py-4">
                      <Skeleton className="h-4 w-56" />
                      <Skeleton className="mt-2 h-3 w-40" />
                    </td>
                    <td className="px-4 py-4">
                      <Skeleton className="h-5 w-16 rounded-full" />
                    </td>
                    <td className="px-4 py-4">
                      <Skeleton className="h-5 w-20 rounded-full" />
                    </td>
                    <td className="px-4 py-4">
                      <Skeleton className="h-4 w-24" />
                    </td>
                    <td className="px-4 py-4">
                      <Skeleton className="h-4 w-24" />
                    </td>
                    <td className="px-4 py-4">
                      <Skeleton className="h-5 w-10 rounded-full" />
                    </td>
                    <td className="px-5 py-4 text-right">
                      <Skeleton className="ml-auto h-8 w-24" />
                    </td>
                  </tr>
                ))
              ) : materials.length === 0 ? (
                <tr>
                  <td
                    colSpan={7}
                    className="px-6 py-12 text-center text-sm text-slate-500"
                  >
                    <p className="font-medium text-slate-700">
                      Không tìm thấy tài liệu nào phù hợp.
                    </p>
                    <p className="mt-1 text-xs text-slate-400">
                      Hãy thử xóa bộ lọc hoặc tạo mới tài liệu ngay bây giờ.
                    </p>
                    {(searchInput || skillFilter || statusFilter) && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="mt-3"
                        onClick={() => {
                          setSearchInput("");
                          setSkillFilter("");
                          setStatusFilter("");
                        }}
                      >
                        Xóa bộ lọc
                      </Button>
                    )}
                  </td>
                </tr>
              ) : (
                materials.map((item) => {
                  const isPublished = item.status === "published";
                  const isToggling = Boolean(togglingIds[item.id]);
                  const isDeleting = Boolean(deletingIds[item.id]);

                  return (
                    <tr
                      key={item.id}
                      className="transition hover:bg-slate-50/70"
                    >
                      <td className="max-w-xs px-5 py-4">
                        <p className="truncate font-semibold text-slate-900">
                          {item.title}
                        </p>
                        {item.topic_tags && item.topic_tags.length > 0 && (
                          <div className="mt-1 flex flex-wrap gap-1">
                            {item.topic_tags.slice(0, 3).map((tag) => (
                              <span
                                key={tag}
                                className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600"
                              >
                                {tag}
                              </span>
                            ))}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-4">
                        <SkillBadge skill={item.skill} />
                      </td>
                      <td className="px-4 py-4">
                        <LevelBadge
                          level={item.level}
                          bandRange={item.band_range}
                        />
                      </td>
                      <td className="px-4 py-4 text-xs font-medium text-slate-600">
                        {item.exam_type}
                      </td>
                      <td className="px-4 py-4 text-xs text-slate-600">
                        <div className="flex items-center gap-1.5">
                          <Clock className="h-3.5 w-3.5 text-slate-400" />
                          <span>{item.duration_minutes}p</span>
                          <span className="text-slate-300">•</span>
                          <span>{item.question_count} câu</span>
                        </div>
                      </td>
                      <td className="px-4 py-4">
                        <div className="flex items-center gap-2">
                          <Switch
                            checked={isPublished}
                            disabled={isToggling}
                            onCheckedChange={(checked) =>
                              void handleTogglePublish(item, checked)
                            }
                            aria-label={`Toggle publish for ${item.title}`}
                          />
                          <span
                            className={`text-xs font-medium ${
                              isPublished
                                ? "text-emerald-700"
                                : "text-slate-500"
                            }`}
                          >
                            {isPublished ? "Published" : "Draft"}
                          </span>
                        </div>
                      </td>
                      <td className="px-5 py-4 text-right">
                        <div className="inline-flex items-center justify-end gap-1">
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() => void handleOpenPreview(item.id)}
                            title="Xem trước phòng thi"
                            className="h-8 px-2 text-slate-600 hover:text-indigo-600"
                          >
                            <Eye className="h-4 w-4" />
                            <span className="sr-only">Preview</span>
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() => void handleOpenEdit(item.id)}
                            title="Chỉnh sửa"
                            className="h-8 px-2 text-slate-600 hover:text-indigo-600"
                          >
                            <Pencil className="h-4 w-4" />
                            <span className="sr-only">Edit</span>
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            disabled={isDeleting}
                            onClick={() => void handleDelete(item)}
                            title="Xóa tài liệu"
                            className="h-8 px-2 text-slate-500 hover:text-rose-600"
                          >
                            <Trash2 className="h-4 w-4" />
                            <span className="sr-only">Delete</span>
                          </Button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </Card>

      {/* Modals */}
      <MaterialFormModal
        open={formOpen}
        onOpenChange={setFormOpen}
        editingMaterial={editingMaterial}
        onSaved={() => void fetchMaterials()}
      />

      <JsonImportModal
        open={importOpen}
        onOpenChange={setImportOpen}
        onImported={() => void fetchMaterials()}
      />

      <MaterialPreviewModal
        open={previewOpen}
        onOpenChange={setPreviewOpen}
        material={previewMaterial}
        loading={previewLoading}
        onEdit={(detail) => {
          setEditingMaterial(detail);
          setFormOpen(true);
        }}
      />
    </div>
  );
}

export default function AdminMaterialsPage() {
  return (
    <AdminGuard>
      <AdminMaterialsContent />
    </AdminGuard>
  );
}
