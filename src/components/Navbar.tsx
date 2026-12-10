"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  CalendarClock,
  ShieldCheck,
  UserPlus,
  GraduationCap,
  BarChart3,
  LayoutDashboard,
  Lock,
  LogOut,
} from "lucide-react";

interface MeUser {
  email: string;
  fullName: string;
  role: "ADMIN" | "OPERATOR" | "STAFF" | "STUDENT";
  roles?: Array<"ADMIN" | "OPERATOR" | "STAFF" | "STUDENT">;
}

const NAV_ITEMS = [
  { href: "/", label: "Tổng quan", icon: LayoutDashboard, roles: ["ADMIN", "OPERATOR"] },
  { href: "/admin", label: "Quản trị (Admin)", icon: ShieldCheck, roles: ["ADMIN"] },
  { href: "/operator", label: "CSKH (Operator)", icon: UserPlus, roles: ["ADMIN", "OPERATOR"] },
  { href: "/trainer", label: "Giảng viên (Trainer)", icon: CalendarClock, roles: ["ADMIN", "OPERATOR", "STAFF"] },
  { href: "/reports", label: "Báo cáo & Lịch HV", icon: BarChart3, roles: ["ADMIN", "OPERATOR", "STAFF"] },
];

export function Navbar() {
  const pathname = usePathname();
  const router = useRouter();
  const appEnv = process.env.NEXT_PUBLIC_APP_ENV ?? "";
  const isStudentMagicPortal = pathname.startsWith("/book/");
  const isLoginPage = pathname === "/login";
  const [me, setMe] = useState<MeUser | null>(null);

  useEffect(() => {
    if (isStudentMagicPortal || isLoginPage) return;
    fetch("/api/auth/me")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.user) setMe(d.user);
      })
      .catch((err) => console.warn("[AUTH_ME_ERROR]", err));
  }, [isStudentMagicPortal, isLoginPage]);

  async function handleLogout() {
    await fetch("/api/auth/logout", { method: "POST" });
    setMe(null);
    router.push("/login");
    router.refresh();
  }

  if (isLoginPage) return null;

  // Bảo mật cô lập tuyệt đối cho Magic Link học viên
  if (isStudentMagicPortal) {
    return (
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-7xl items-center justify-between px-4 py-3 sm:px-6">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-indigo-600 text-white font-bold shadow-sm">
              <GraduationCap className="h-5 w-5" />
            </div>
            <div>
              <div className="text-sm font-bold text-slate-900 leading-tight">
                Cổng Lịch Học Cá Nhân
              </div>
              <div className="text-[11px] text-slate-500">
                Chỉ hiển thị lịch học thuộc hồ sơ của bạn
              </div>
            </div>
          </div>

          <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 border border-emerald-200 px-3 py-1 text-[11px] font-semibold text-emerald-700">
            <Lock className="h-3 w-3" />
            Magic Link Riêng Tư
          </span>
        </div>
      </header>
    );
  }

  const userRoles = me ? (me.roles && me.roles.length > 0 ? me.roles : [me.role]) : [];
  const allowedNavItems = me
    ? NAV_ITEMS.filter((item) => item.roles.some((r) => userRoles.includes(r as MeUser["role"])))
    : [];

  return (
    <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/90 backdrop-blur">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2 px-4 py-3 sm:px-6">
        <Link href={me?.role === "STAFF" ? "/trainer" : "/"} className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-indigo-600 text-white font-bold shadow-sm">
            HC
          </div>
          <div>
            <div className="flex items-center gap-2 text-sm font-bold text-slate-900 leading-tight">
              <span>Hybrid Coaching Orchestrator</span>
              {(appEnv === "dev" || appEnv === "test") && (
                <span
                  className={`rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${
                    appEnv === "test"
                      ? "bg-purple-100 text-purple-700"
                      : "bg-amber-100 text-amber-800"
                  }`}
                >
                  {appEnv}
                </span>
              )}
            </div>
            <div className="text-[11px] text-slate-500">
              SRS v1.1 • UTC Core / GMT+7 Reports
            </div>
          </div>
        </Link>

        <div className="flex flex-wrap items-center gap-2">
          <nav className="flex flex-wrap items-center gap-1">
            {allowedNavItems.map((item) => {
              const Icon = item.icon;
              const active =
                item.href === "/" ? pathname === "/" : pathname.startsWith(item.href);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                    active
                      ? "bg-indigo-50 text-indigo-700 ring-1 ring-indigo-200"
                      : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span>{item.label}</span>
                </Link>
              );
            })}
          </nav>

          {me && (
            <div className="flex items-center gap-2 border-l border-slate-200 pl-2 text-xs">
              <span className="hidden sm:inline text-slate-600 font-medium">
                {me.fullName}{" "}
                {userRoles.map((r) => (
                  <span
                    key={r}
                    className="ml-1 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-700"
                  >
                    {r}
                  </span>
                ))}
              </span>
              <button
                onClick={handleLogout}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                title="Đăng xuất"
              >
                <LogOut className="h-3.5 w-3.5" />
                Đăng xuất
              </button>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
