"use client";

import Link from "next/link";
import { ArrowLeft, LogIn, ShieldAlert } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";

export function AdminGuard({ children }: { children: React.ReactNode }) {
  const { user, loading, isAdmin } = useAuth();

  if (loading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-9 w-64" />
        <Skeleton className="h-24 w-full rounded-2xl" />
        <Skeleton className="h-64 w-full rounded-2xl" />
      </div>
    );
  }

  if (!user || !isAdmin) {
    return (
      <div className="mx-auto max-w-lg py-12">
        <Card className="border-rose-200/80 shadow-sm">
          <CardContent className="flex flex-col items-center px-6 py-10 text-center">
            <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-rose-50 text-rose-600">
              <ShieldAlert className="h-7 w-7" />
            </div>
            <span className="mt-4 rounded-full border border-rose-200 bg-rose-50 px-3 py-0.5 text-xs font-semibold text-rose-700">
              403 Forbidden
            </span>
            <h1 className="mt-3 text-xl font-bold tracking-tight text-slate-900">
              403 Không có quyền truy cập
            </h1>
            <p className="mt-2 text-sm leading-relaxed text-slate-600">
              Trang này chỉ dành cho quản trị viên (Staff / Superuser).
              {user
                ? " Tài khoản hiện tại của bạn chưa được cấp quyền quản trị."
                : " Vui lòng đăng nhập bằng tài khoản quản trị để tiếp tục."}
            </p>
            <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
              <Button asChild variant="outline">
                <Link href="/">
                  <ArrowLeft className="h-4 w-4" />
                  Về Thư viện đề thi
                </Link>
              </Button>
              {!user && (
                <Button asChild>
                  <Link href="/login">
                    <LogIn className="h-4 w-4" />
                    Đăng nhập
                  </Link>
                </Button>
              )}
            </div>
          </CardContent>
        </Card>
      </div>
    );
  }

  return <>{children}</>;
}
