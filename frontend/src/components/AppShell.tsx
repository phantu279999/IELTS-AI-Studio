"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  NotebookPen,
  BookMarked,
  BookOpen,
  ClipboardCheck,
  FolderCog,
  FolderHeart,
  GraduationCap,
  History,
  LogIn,
  LogOut,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { useAuth } from "@/contexts/AuthContext";
import { listAdminReviews } from "@/lib/api";
import {Capture} from "@/components/vocab/Capture";
import {Tools} from "@/components/study/Tools";
import { Button } from "@/components/ui/button";

interface NavItem {
  href: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  match: (pathname: string) => boolean;
}

const PUBLIC_NAV_ITEMS: NavItem[] = [
  {
    href: "/",
    label: "Thư viện đề thi",
    icon: BookMarked,
    match: (p) => p === "/" || p.startsWith("/exam"),
  },
  {
    href: "/vocabulary",
    label: "Từ vựng & Flashcard",
    icon: BookOpen,
    match: (p) => p.startsWith("/vocabulary"),
  },
  {
    href: "/history",
    label: "Lịch sử thi & Tiến độ",
    icon: History,
    match: (p) => p.startsWith("/history"),
  },
];

const USER_NAV_ITEMS: NavItem[] = [
  {href:"/classroom",label:"Lớp học của tôi",icon:Users,match:p=>p.startsWith("/classroom")},
  { href:"/plan",label:"Lộ trình của tôi",icon:GraduationCap,match:p=>p==="/plan" },
  { href:"/rooms",label:"Phòng thi",icon:Users,match:p=>p==="/rooms" },
  { href: "/notebook", label: "Sổ lỗi Writing", icon: NotebookPen, match: p => p === "/notebook" },
  {
    href: "/my-materials",
    label: "Tài liệu của tôi",
    icon: FolderHeart,
    match: (p) => p.startsWith("/my-materials"),
  },
];

const ADMIN_NAV_ITEMS: NavItem[] = [
  {href:"/admin/evaluation",label:"Kiểm định và chi phí AI",icon:ClipboardCheck,match:p=>p==="/admin/evaluation"},
  { href: "/admin/skills", label: "AI chấm Writing", icon: NotebookPen, match: p => p === "/admin/skills" },
  {
    href: "/admin/reviews",
    label: "Duyệt tài liệu",
    icon: ClipboardCheck,
    match: (p) => p.startsWith("/admin/reviews"),
  },
  {
    href: "/admin/materials",
    label: "Quản trị tài liệu",
    icon: FolderCog,
    match: (p) => p.startsWith("/admin/materials"),
  },
  {
    href: "/admin/users",
    label: "Quản lý người dùng",
    icon: Users,
    match: (p) => p.startsWith("/admin/users"),
  },
];

function getInitials(name?: string, username?: string): string {
  const source = (name || username || "U").trim();
  const parts = source.split(/\s+/);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
  }
  return source.slice(0, 2).toUpperCase();
}

function getRoleMeta(user: { is_superuser: boolean; is_staff: boolean }) {
  if (user.is_superuser) {
    return {
      label: "Superuser",
      cls: "border-violet-200 bg-violet-50 text-violet-700",
    };
  }
  if (user.is_staff) {
    return {
      label: "Staff",
      cls: "border-indigo-200 bg-indigo-50 text-indigo-700",
    };
  }
  return {
    label: "Member",
    cls: "border-slate-200 bg-slate-100 text-slate-600",
  };
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { user, loading, isAdmin, logout } = useAuth();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [pendingReviewsCount, setPendingReviewsCount] = useState<number>(0);

  useEffect(() => {
    if (!isAdmin) {
      setPendingReviewsCount(0);
      return;
    }
    let active = true;
    listAdminReviews({ page: 1, page_size: 1 })
      .then((res) => {
        if (active) setPendingReviewsCount(res.total || 0);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [isAdmin, pathname]);

  const handleLogout = () => {
    logout();
    setMobileOpen(false);
    router.push("/");
  };

  const renderNavLinks = (isCollapsed: boolean, closeMobile?: () => void) => (
    <div className="space-y-4">
      <div className="space-y-1">
        {PUBLIC_NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = item.match(pathname);
          return (
            <Link
              key={item.href}
              href={item.href}
              onClick={closeMobile}
              title={isCollapsed ? item.label : undefined}
              className={cn(
                "flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-colors",
                active
                  ? "bg-indigo-50 text-indigo-700"
                  : "text-slate-600 hover:bg-slate-100/80 hover:text-slate-900",
                isCollapsed && "justify-center px-2"
              )}
            >
              <Icon
                className={cn(
                  "h-4 w-4 shrink-0",
                  active ? "text-indigo-600" : "text-slate-400"
                )}
              />
              {!isCollapsed && <span className="truncate">{item.label}</span>}
            </Link>
          );
        })}

        {user &&
          USER_NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = item.match(pathname);
            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={closeMobile}
                title={isCollapsed ? item.label : undefined}
                className={cn(
                  "flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-colors",
                  active
                    ? "bg-indigo-50 text-indigo-700"
                    : "text-slate-600 hover:bg-slate-100/80 hover:text-slate-900",
                  isCollapsed && "justify-center px-2"
                )}
              >
                <Icon
                  className={cn(
                    "h-4 w-4 shrink-0",
                    active ? "text-indigo-600" : "text-slate-400"
                  )}
                />
                {!isCollapsed && <span className="truncate">{item.label}</span>}
              </Link>
            );
          })}
      </div>

      {isAdmin && (
        <div className="space-y-1 border-t border-slate-100 pt-3">
          {!isCollapsed && (
            <p className="px-3 pb-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              Admin
            </p>
          )}
          {ADMIN_NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = item.match(pathname);
            const isReviews = item.href === "/admin/reviews";
            const showCount = isReviews && pendingReviewsCount > 0;
            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={closeMobile}
                title={
                  isCollapsed
                    ? showCount
                      ? `${item.label} (${pendingReviewsCount})`
                      : item.label
                    : undefined
                }
                className={cn(
                  "relative flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-colors",
                  active
                    ? "bg-indigo-50 text-indigo-700"
                    : "text-slate-600 hover:bg-slate-100/80 hover:text-slate-900",
                  isCollapsed && "justify-center px-2"
                )}
              >
                <Icon
                  className={cn(
                    "h-4 w-4 shrink-0",
                    active ? "text-indigo-600" : "text-slate-400"
                  )}
                />
                {!isCollapsed && (
                  <>
                    <span className="flex-1 truncate">{item.label}</span>
                    {showCount && (
                      <span className="inline-flex min-w-[20px] items-center justify-center rounded-full border border-amber-200 bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-800">
                        {pendingReviewsCount}
                      </span>
                    )}
                  </>
                )}
                {isCollapsed && showCount && (
                  <span className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-amber-500" />
                )}
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );

  const renderAuthFooter = (isCollapsed: boolean, closeMobile?: () => void) => {
    if (loading) {
      return (
        <div className="border-t border-slate-200 p-3">
          <div className="h-10 animate-pulse rounded-xl bg-slate-100" />
        </div>
      );
    }

    if (!user) {
      if (isCollapsed) {
        return (
          <div className="flex flex-col items-center gap-2 border-t border-slate-200 p-3">
            <Link
              href="/login"
              title="Đăng nhập"
              className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-600 text-white hover:bg-indigo-700"
            >
              <LogIn className="h-4 w-4" />
            </Link>
          </div>
        );
      }

      return (
        <div className="space-y-2 border-t border-slate-200 p-3.5">
          <Button asChild className="w-full" size="sm">
            <Link href="/login" onClick={closeMobile}>
              <LogIn className="h-3.5 w-3.5" />
              Đăng nhập
            </Link>
          </Button>
          <Button asChild variant="outline" className="w-full" size="sm">
            <Link href="/register" onClick={closeMobile}>
              <UserPlus className="h-3.5 w-3.5" />
              Đăng ký
            </Link>
          </Button>
        </div>
      );
    }

    const role = getRoleMeta(user);
    const initials = getInitials(user.full_name, user.username);

    if (isCollapsed) {
      return (
        <div className="flex flex-col items-center gap-2 border-t border-slate-200 p-3">
          <div
            className="flex h-9 w-9 items-center justify-center rounded-full bg-indigo-100 text-xs font-bold text-indigo-700"
            title={`${user.full_name || user.username} (${role.label})`}
          >
            {initials}
          </div>
          <button
            type="button"
            onClick={handleLogout}
            title="Đăng xuất"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-rose-600"
          >
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      );
    }

    return (
      <div className="space-y-2.5 border-t border-slate-200 p-3.5">
        <div className="flex items-center gap-2.5 rounded-xl border border-slate-200/80 bg-slate-50/80 p-2.5">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-indigo-600 text-xs font-bold text-white">
            {initials}
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5">
              <p className="truncate text-xs font-semibold text-slate-900">
                {user.full_name || user.username}
              </p>
              <span
                className={cn(
                  "shrink-0 rounded-full border px-1.5 py-0.2 text-[10px] font-semibold",
                  role.cls
                )}
              >
                {role.label}
              </span>
            </div>
            <p className="truncate text-[11px] text-slate-500">{user.email}</p>
          </div>
        </div>

        <Button
          variant="outline"
          size="sm"
          onClick={handleLogout}
          className="w-full justify-center text-slate-600 hover:border-rose-200 hover:bg-rose-50 hover:text-rose-700"
        >
          <LogOut className="h-3.5 w-3.5" />
          Đăng xuất
        </Button>
      </div>
    );
  };

  return (
    <div className="flex min-h-screen bg-[#F8FAFC] text-slate-900">
      {/* Desktop Sidebar */}
      <aside
        className={cn(
          "sticky top-0 hidden h-screen shrink-0 flex-col border-r border-slate-200 bg-white transition-all duration-200 lg:flex",
          collapsed ? "w-[72px]" : "w-64"
        )}
      >
        <div className="flex h-16 items-center justify-between border-b border-slate-200 px-3.5">
          <Link
            href="/"
            className="flex min-w-0 items-center gap-2.5 text-slate-900 transition-opacity hover:opacity-85"
          >
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-indigo-600 text-white shadow-sm">
              <GraduationCap className="h-5 w-5" />
            </div>
            {!collapsed && (
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold tracking-tight text-slate-900">
                  IELTS AI Studio
                </p>
                <p className="truncate text-[11px] font-medium text-slate-500">
                  Academic Library
                </p>
              </div>
            )}
          </Link>

          <button
            type="button"
            onClick={() => setCollapsed((c) => !c)}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700"
            title={collapsed ? "Mở rộng thanh bên" : "Thu gọn thanh bên"}
          >
            {collapsed ? (
              <PanelLeftOpen className="h-4 w-4" />
            ) : (
              <PanelLeftClose className="h-4 w-4" />
            )}
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto p-3">
          {renderNavLinks(collapsed)}
        </nav>

        {renderAuthFooter(collapsed)}
      </aside>

      {/* Mobile Drawer Overlay */}
      {mobileOpen && (
        <div
          className="fixed inset-0 z-50 flex lg:hidden"
          role="dialog"
          aria-modal="true"
        >
          <div
            className="fixed inset-0 bg-slate-950/40 backdrop-blur-sm"
            onClick={() => setMobileOpen(false)}
          />
          <aside className="relative z-10 flex w-72 max-w-[85vw] flex-col border-r border-slate-200 bg-white shadow-xl">
            <div className="flex h-16 items-center justify-between border-b border-slate-200 px-4">
              <Link
                href="/"
                onClick={() => setMobileOpen(false)}
                className="flex items-center gap-2.5"
              >
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-600 text-white">
                  <GraduationCap className="h-5 w-5" />
                </div>
                <div>
                  <p className="text-sm font-semibold text-slate-900">
                    IELTS AI Studio
                  </p>
                  <p className="text-[11px] text-slate-500">Academic Library</p>
                </div>
              </Link>
              <button
                type="button"
                onClick={() => setMobileOpen(false)}
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
                aria-label="Close navigation menu"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <nav className="flex-1 overflow-y-auto p-3">
              {renderNavLinks(false, () => setMobileOpen(false))}
            </nav>

            {renderAuthFooter(false, () => setMobileOpen(false))}
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Mobile Top Bar */}
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b border-slate-200 bg-white/95 px-4 backdrop-blur lg:hidden">
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50"
              aria-label="Open navigation menu"
            >
              <Menu className="h-4 w-4" />
            </button>
            <Link href="/" className="flex items-center gap-2">
              <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-indigo-600 text-white">
                <GraduationCap className="h-4 w-4" />
              </div>
              <span className="text-sm font-semibold text-slate-900">
                IELTS AI Studio
              </span>
            </Link>
          </div>

          {!loading && !user && (
            <Button asChild size="sm">
              <Link href="/login">Đăng nhập</Link>
            </Button>
          )}
        </header>

        <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6 lg:px-8">
          {pathname.startsWith("/exam/")&&<Tools key={`exam-tools:${pathname}`} />}
          {children}
          <Capture key={`vocab-capture:${pathname}`} />
        </main>
      </div>
    </div>
  );
}
