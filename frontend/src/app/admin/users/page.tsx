"use client";

import { useCallback, useEffect, useState } from "react";
import {
  AlertCircle,
  Loader2,
  RefreshCw,
  Search,
  Shield,
  ShieldCheck,
  UserCheck,
  Users,
} from "lucide-react";
import { AdminGuard } from "@/components/AdminGuard";
import { useAuth } from "@/contexts/AuthContext";
import { listAdminUsers, updateAdminUser } from "@/lib/api";
import type { UserPublic } from "@/types/ielts";
import { formatDateTime } from "@/components/Badges";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";

function AdminUsersContent() {
  const { user: currentUser } = useAuth();
  const [users, setUsers] = useState<UserPublic[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [activeFilter, setActiveFilter] = useState<"" | "true" | "false">("");
  const [staffFilter, setStaffFilter] = useState<"" | "true" | "false">("");
  const [updatingId, setUpdatingId] = useState<string | null>(null);

  const loadUsers = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await listAdminUsers({
        q: search.trim() || undefined,
        is_active: activeFilter || undefined,
        is_staff: staffFilter || undefined,
      });
      setUsers(data);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Không thể tải danh sách người dùng."
      );
    } finally {
      setLoading(false);
    }
  }, [search, activeFilter, staffFilter]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadUsers();
    }, 200);
    return () => clearTimeout(timer);
  }, [loadUsers]);

  const handleToggleField = async (
    target: UserPublic,
    field: "is_active" | "is_staff",
    nextVal: boolean
  ) => {
    setUpdatingId(target.id);
    setError(null);
    try {
      const updated = await updateAdminUser(target.id, { [field]: nextVal });
      setUsers((prev) =>
        prev.map((u) => (u.id === updated.id ? updated : u))
      );
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Không thể cập nhật quyền người dùng."
      );
    } finally {
      setUpdatingId(null);
    }
  };

  const activeCount = users.filter((u) => u.is_active).length;
  const staffCount = users.filter((u) => u.is_staff || u.is_superuser).length;

  return (
    <div className="space-y-6">
      {/* Header */}
      <section className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-indigo-200 bg-indigo-50 px-2.5 py-0.5 text-xs font-semibold text-indigo-700">
            <Shield className="h-3.5 w-3.5" />
            Admin RBAC
          </span>
          <h1 className="mt-2 text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
            Quản lý người dùng
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Quản trị tài khoản theo mô hình Django RBAC: kích hoạt/vô hiệu hóa
            và phân quyền Staff.
          </p>
        </div>

        <Button
          variant="outline"
          size="sm"
          onClick={() => void loadUsers()}
          disabled={loading}
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          Làm mới
        </Button>
      </section>

      {/* Summary KPI */}
      <section className="grid gap-4 sm:grid-cols-3">
        <Card>
          <CardContent className="flex items-center gap-4 p-5">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600">
              <Users className="h-5 w-5" />
            </div>
            <div>
              <p className="text-xs font-medium text-slate-500">
                Tổng người dùng
              </p>
              <p className="mt-0.5 text-2xl font-bold text-slate-900">
                {users.length}
              </p>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="flex items-center gap-4 p-5">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600">
              <UserCheck className="h-5 w-5" />
            </div>
            <div>
              <p className="text-xs font-medium text-slate-500">
                Đang hoạt động
              </p>
              <p className="mt-0.5 text-2xl font-bold text-slate-900">
                {activeCount}
              </p>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="flex items-center gap-4 p-5">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-violet-50 text-violet-600">
              <ShieldCheck className="h-5 w-5" />
            </div>
            <div>
              <p className="text-xs font-medium text-slate-500">
                Staff / Superuser
              </p>
              <p className="mt-0.5 text-2xl font-bold text-slate-900">
                {staffCount}
              </p>
            </div>
          </CardContent>
        </Card>
      </section>

      {/* Search & Filter Bar */}
      <section className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm md:flex-row md:items-center md:justify-between">
        <div className="relative flex-1 max-w-md">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Tìm theo email, username hoặc họ tên..."
            className="pl-9"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Lọc trạng thái hoạt động"
            value={activeFilter}
            onChange={(e) =>
              setActiveFilter(e.target.value as "" | "true" | "false")
            }
            className="h-9 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 focus:border-indigo-500 focus:outline-none"
          >
            <option value="">Tất cả trạng thái</option>
            <option value="true">Active (Hoạt động)</option>
            <option value="false">Inactive (Đã khóa)</option>
          </select>

          <select
            aria-label="Lọc vai trò"
            value={staffFilter}
            onChange={(e) =>
              setStaffFilter(e.target.value as "" | "true" | "false")
            }
            className="h-9 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 focus:border-indigo-500 focus:outline-none"
          >
            <option value="">Tất cả vai trò</option>
            <option value="true">Staff / Admin</option>
            <option value="false">Member</option>
          </select>
        </div>
      </section>

      {error && (
        <div className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
          <AlertCircle className="h-4 w-4 shrink-0 text-rose-600" />
          <span>{error}</span>
        </div>
      )}

      {/* Users Table */}
      <Card className="overflow-hidden">
        {loading ? (
          <div className="flex items-center justify-center gap-2.5 py-14 text-sm text-slate-500">
            <Loader2 className="h-4 w-4 animate-spin" />
            <span>Đang tải danh sách người dùng...</span>
          </div>
        ) : users.length === 0 ? (
          <div className="px-6 py-14 text-center text-sm text-slate-500">
            Không tìm thấy người dùng phù hợp.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
              <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-5 py-3.5">Người dùng</th>
                  <th className="px-5 py-3.5">Vai trò</th>
                  <th className="px-5 py-3.5">Active</th>
                  <th className="px-5 py-3.5">Staff</th>
                  <th className="px-5 py-3.5">Ngày tạo</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 bg-white">
                {users.map((u) => {
                  const isSelf = currentUser?.id === u.id;
                  const isSuper = u.is_superuser;
                  const isUpdating = updatingId === u.id;
                  const activeDisabled = isSelf || isSuper || isUpdating;
                  const staffDisabled = isSelf || isSuper || isUpdating;

                  return (
                    <tr
                      key={u.id}
                      className="transition-colors hover:bg-slate-50/70"
                    >
                      <td className="px-5 py-4">
                        <div className="flex items-center gap-3">
                          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-indigo-100 text-xs font-bold text-indigo-700">
                            {(u.full_name || u.username || "U")
                              .slice(0, 2)
                              .toUpperCase()}
                          </div>
                          <div>
                            <div className="flex items-center gap-1.5">
                              <p className="font-medium text-slate-900">
                                {u.full_name || u.username}
                              </p>
                              {isSelf && (
                                <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-500">
                                  Bạn
                                </span>
                              )}
                            </div>
                            <p className="text-xs text-slate-500">
                              @{u.username} · {u.email}
                            </p>
                          </div>
                        </div>
                      </td>

                      <td className="px-5 py-4">
                        {u.is_superuser ? (
                          <span className="inline-flex items-center rounded-full border border-violet-200 bg-violet-50 px-2.5 py-0.5 text-xs font-semibold text-violet-700">
                            Superuser
                          </span>
                        ) : u.is_staff ? (
                          <span className="inline-flex items-center rounded-full border border-indigo-200 bg-indigo-50 px-2.5 py-0.5 text-xs font-semibold text-indigo-700">
                            Staff
                          </span>
                        ) : (
                          <span className="inline-flex items-center rounded-full border border-slate-200 bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-600">
                            Member
                          </span>
                        )}
                      </td>

                      <td className="px-5 py-4">
                        <div
                          className="inline-flex items-center gap-2"
                          title={
                            isSelf
                              ? "Không thể tự vô hiệu hóa tài khoản của chính bạn"
                              : isSuper
                              ? "Không thể vô hiệu hóa tài khoản Superuser"
                              : undefined
                          }
                        >
                          <Switch
                            checked={u.is_active}
                            disabled={activeDisabled}
                            onCheckedChange={(checked) =>
                              void handleToggleField(u, "is_active", checked)
                            }
                          />
                          <span
                            className={`text-xs font-medium ${
                              u.is_active
                                ? "text-emerald-700"
                                : "text-slate-400"
                            }`}
                          >
                            {u.is_active ? "Active" : "Disabled"}
                          </span>
                        </div>
                      </td>

                      <td className="px-5 py-4">
                        <div
                          className="inline-flex items-center gap-2"
                          title={
                            isSelf
                              ? "Không thể tự thay đổi quyền Staff của chính bạn"
                              : isSuper
                              ? "Không thể thu hồi quyền Staff của Superuser"
                              : undefined
                          }
                        >
                          <Switch
                            checked={u.is_staff}
                            disabled={staffDisabled}
                            onCheckedChange={(checked) =>
                              void handleToggleField(u, "is_staff", checked)
                            }
                          />
                          <span
                            className={`text-xs font-medium ${
                              u.is_staff
                                ? "text-indigo-700"
                                : "text-slate-400"
                            }`}
                          >
                            {u.is_staff ? "Staff" : "No"}
                          </span>
                        </div>
                      </td>

                      <td className="px-5 py-4 text-xs text-slate-500">
                        {formatDateTime(u.created_at)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}

export default function AdminUsersPage() {
  return (
    <AdminGuard>
      <AdminUsersContent />
    </AdminGuard>
  );
}
