import Link from "next/link";
import {
  ShieldCheck,
  UserPlus,
  CalendarClock,
  GraduationCap,
  BarChart3,
  Cpu,
  Lock,
  Clock,
  Video,
} from "lucide-react";

const PORTALS = [
  {
    href: "/admin",
    title: "Cổng Quản Trị (Admin)",
    desc: "Cấu hình Kho đầu việc (FR-01), Kho link One Zoom & trần MAX_CONCURRENT_ZOOM (FR-03), Bản mẫu gói Program Template (FR-04) và Sự kiện định kỳ.",
    icon: ShieldCheck,
    color: "bg-indigo-50 text-indigo-700 border-indigo-200",
  },
  {
    href: "/operator",
    title: "Cổng Tư Vấn / CSKH (Operator)",
    desc: "Kích hoạt hồ sơ khách hàng, tự động tính End_Date, Clone chuỗi N buổi & gán sự kiện Cohort (FR-05), tạo Magic Link và duyệt thu phí đổi lịch (FR-10).",
    icon: UserPlus,
    color: "bg-emerald-50 text-emerald-700 border-emerald-200",
  },
  {
    href: "/trainer",
    title: "Cổng Giảng Viên (Trainer / Mentor)",
    desc: "Khai báo giờ làm việc & khung giờ nghỉ bắt buộc (FR-02), đồng bộ Google Calendar 2 chiều, xem Host Key 6 số giải mã bảo mật và điểm danh (FR-13).",
    icon: CalendarClock,
    color: "bg-amber-50 text-amber-700 border-amber-200",
  },
  {
    href: "/book/demo-token",
    title: "Cổng Học Viên (Upfront Batch Booking)",
    desc: "Đăng nhập Magic Link, tự nhận múi giờ trình duyệt (FR-06), đặt trọn gói N buổi theo thứ tự với giữ chỗ Redis 15 phút (FR-07) và Dời lịch Domino (FR-08..10).",
    icon: GraduationCap,
    color: "bg-sky-50 text-sky-700 border-sky-200",
  },
  {
    href: "/reports",
    title: "Trung Tâm Báo Cáo (Cố định GMT+7)",
    desc: "Giờ làm việc nhân sự & chạm trần 5h/ngày (FR-14), Tiến độ học viên & hạn mức x/2 (FR-15), Lịch trống do dời/hủy (FR-16) kèm xuất CSV chuẩn Excel.",
    icon: BarChart3,
    color: "bg-purple-50 text-purple-700 border-purple-200",
  },
];

const CORE_SPECS = [
  {
    icon: Clock,
    title: "Quy tắc sức khỏe 5h / 1.5h",
    detail: "Gom Work Streaks khi khoảng nghỉ < 90p; tự động loại trừ khung giờ vượt 300 phút liên tục.",
  },
  {
    icon: Cpu,
    title: "Chấm điểm Zero-Gap Scoring",
    detail: "Khớp liền lịch (+100), phạt micro-gap (-80), cân bằng tải tuần (+0..+30).",
  },
  {
    icon: Video,
    title: "One Zoom Bin-Packing",
    detail: "Kiểm soát trần MAX_CONCURRENT_ZOOM, đệm ±10p và gom phòng vừa kết thúc gần nhất.",
  },
  {
    icon: Lock,
    title: "Serializable + AES-256-GCM",
    detail: "Distributed Lock + PostgreSQL Serializable chống đặt trùng; mã hóa Host Key & Refresh Token.",
  },
];

export default function HomePage() {
  return (
    <div className="space-y-8">
      <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="max-w-3xl space-y-2">
            <span className="inline-flex items-center rounded-full bg-indigo-50 px-3 py-1 text-xs font-semibold text-indigo-700">
              SRS v1.0 • Hybrid Coaching & Training Orchestrator
            </span>
            <h1 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
              Hệ Thống Điều Phối Chương Trình Đồng Hành & Đặt Lịch Đào Tạo Lai
            </h1>
            <p className="text-sm text-slate-600 leading-relaxed">
              Kết hợp Coaching 1:1 linh hoạt, Group Coaching cố định hàng tuần và Sự kiện Cohort theo
              cấp độ gói (Community / Pro / Elite). Toàn bộ thời gian lưu chuẩn UTC và quy đổi tập
              trung về GMT+7 tại phân hệ báo cáo.
            </p>
          </div>
          <div className="flex gap-2">
            <Link
              href="/operator"
              className="rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-indigo-700"
            >
              + Kích hoạt học viên
            </Link>
            <Link
              href="/reports"
              className="rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
            >
              Xem báo cáo GMT+7
            </Link>
          </div>
        </div>

        <div className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {CORE_SPECS.map((spec) => {
            const Icon = spec.icon;
            return (
              <div
                key={spec.title}
                className="rounded-xl border border-slate-100 bg-slate-50 p-4"
              >
                <div className="flex items-center gap-2 text-indigo-700 font-semibold text-xs">
                  <Icon className="h-4 w-4" />
                  <span>{spec.title}</span>
                </div>
                <p className="mt-1.5 text-xs text-slate-600 leading-relaxed">{spec.detail}</p>
              </div>
            );
          })}
        </div>
      </section>

      <section className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
        {PORTALS.map((portal) => {
          const Icon = portal.icon;
          return (
            <Link
              key={portal.href}
              href={portal.href}
              className="group flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition hover:border-indigo-300 hover:shadow-md"
            >
              <div>
                <div
                  className={`inline-flex h-10 w-10 items-center justify-center rounded-xl border ${portal.color}`}
                >
                  <Icon className="h-5 w-5" />
                </div>
                <h2 className="mt-4 text-base font-bold text-slate-900 group-hover:text-indigo-700">
                  {portal.title}
                </h2>
                <p className="mt-2 text-xs text-slate-600 leading-relaxed">{portal.desc}</p>
              </div>
              <div className="mt-4 text-xs font-semibold text-indigo-600 group-hover:translate-x-0.5 transition">
                Mở phân hệ →
              </div>
            </Link>
          );
        })}
      </section>
    </div>
  );
}
