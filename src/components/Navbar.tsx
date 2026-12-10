"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  CalendarClock,
  ShieldCheck,
  UserPlus,
  GraduationCap,
  BarChart3,
  LayoutDashboard,
  Lock,
} from "lucide-react";

const NAV_ITEMS = [
  { href: "/", label: "Tổng quan", icon: LayoutDashboard },
  { href: "/admin", label: "Quản trị (Admin)", icon: ShieldCheck },
  { href: "/operator", label: "CSKH (Operator)", icon: UserPlus },
  { href: "/trainer", label: "Giảng viên (Trainer)", icon: CalendarClock },
  { href: "/reports", label: "Báo cáo GMT+7", icon: BarChart3 },
];

export function Navbar() {
  const pathname = usePathname();
  const appEnv = process.env.NEXT_PUBLIC_APP_ENV ?? "";
  const isStudentMagicPortal = pathname.startsWith("/book/");

  // Bảo mật cô lập cho Magic Link học viên:
  // Học viên chỉ thấy header tối giản của chính mình, TUYỆT ĐỐI KHÔNG hiển thị menu Tổng quan / Admin / CSKH / Giảng viên / Báo cáo.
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

  return (
    <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/90 backdrop-blur">
      <div className="mx-auto flex max-w-7xl items-center justify-between px-4 py-3 sm:px-6">
        <Link href="/" className="flex items-center gap-2.5">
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
              SRS v1.0 • UTC Core / GMT+7 Reports
            </div>
          </div>
        </Link>

        <nav className="flex flex-wrap items-center gap-1">
          {NAV_ITEMS.map((item) => {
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
      </div>
    </header>
  );
}
