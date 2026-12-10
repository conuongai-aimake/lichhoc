"use client";

import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { ShieldCheck, Lock, AlertCircle } from "lucide-react";

const ERROR_MESSAGES: Record<string, string> = {
  unregistered:
    "Email Google của bạn chưa được Admin cấp tài khoản trong hệ thống. Vui lòng liên hệ Quản trị viên.",
  inactive: "Tài khoản của bạn đang bị vô hiệu hóa / tạm khóa.",
  student_use_magic_link:
    "Tài khoản Học viên vui lòng truy cập bằng đường dẫn Magic Link riêng tư đã được CSKH gửi qua email.",
  oauth_not_configured: "Hệ thống chưa cấu hình Google OAuth Client ID/Secret.",
  oauth_exchange_failed: "Xác thực Google thất bại. Vui lòng thử đăng nhập lại.",
  missing_code: "Thiếu mã xác thực từ Google.",
  no_email: "Không lấy được địa chỉ email từ tài khoản Google.",
};

function LoginContent() {
  const searchParams = useSearchParams();
  const errorKey = searchParams.get("error");
  const nextPath = searchParams.get("next") || "/";
  const errorText = errorKey ? ERROR_MESSAGES[errorKey] ?? "Đăng nhập thất bại." : null;

  return (
    <div className="min-h-[80vh] flex items-center justify-center px-4">
      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-8 shadow-sm space-y-6">
        <div className="text-center space-y-2">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-indigo-600 text-white shadow-sm">
            <ShieldCheck className="h-6 w-6" />
          </div>
          <h1 className="text-xl font-bold text-slate-900">
            Đăng nhập Hệ thống Điều phối
          </h1>
          <p className="text-xs text-slate-500">
            Đăng nhập bằng Google: Nhân sự nội bộ vào cổng công việc, Học viên đã ghi danh vào thẳng lịch học cá nhân.
          </p>
        </div>

        {errorText && (
          <div className="rounded-xl border border-rose-200 bg-rose-50 p-3.5 text-xs text-rose-800 flex items-start gap-2">
            <AlertCircle className="h-4 w-4 shrink-0 text-rose-600 mt-0.5" />
            <span>{errorText}</span>
          </div>
        )}

        <a
          href={`/api/auth/login?next=${encodeURIComponent(nextPath)}`}
          className="flex w-full items-center justify-center gap-2.5 rounded-xl bg-slate-900 px-4 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-slate-800"
        >
          <Lock className="h-4 w-4" />
          Đăng nhập bằng tài khoản Google
        </a>

        <div className="rounded-xl bg-slate-50 border border-slate-100 p-3.5 text-[11px] text-slate-600 space-y-1">
          <div className="font-semibold text-slate-800">Lưu ý bảo mật:</div>
          <p>• Chỉ email đã được cấp tài khoản nội bộ hoặc đã ghi danh chương trình mới có thể truy cập.</p>
          <p>• Học viên đăng nhập bằng email Google đã ghi danh sẽ được đưa thẳng vào trang lịch học cá nhân (hoặc mở trực tiếp Magic Link trong email).</p>
        </div>
      </div>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={<div className="p-8 text-center text-sm text-slate-500">Đang tải...</div>}>
      <LoginContent />
    </Suspense>
  );
}
