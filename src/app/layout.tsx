import type { Metadata } from "next";
import "./globals.css";
import { Navbar } from "@/components/Navbar";

export const metadata: Metadata = {
  title: "Hybrid Coaching & Training Orchestrator (SRS v1.0)",
  description:
    "Hệ thống Điều phối Chương trình Đồng hành & Đặt lịch Đào tạo Lai — Coaching 1:1, Group Coaching, One Zoom Bin-Packing, Google Calendar 2 chiều & Báo cáo GMT+7",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="vi">
      <body className="min-h-screen bg-slate-50 text-slate-900 antialiased">
        <Navbar />
        <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6">{children}</main>
      </body>
    </html>
  );
}
