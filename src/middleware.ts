import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE_NAME, verifySessionToken } from "@/lib/session";

const PUBLIC_PATHS = ["/login", "/api/auth/", "/book/", "/api/booking/", "/api/reschedule", "/api/webhooks/"];

function isPublicPath(pathname: string): boolean {
  if (pathname.startsWith("/_next/") || pathname.startsWith("/favicon")) return true;
  return PUBLIC_PATHS.some((p) => pathname === p || pathname.startsWith(p));
}

/**
 * 🔴 BLOCKER Bảo mật & Phân quyền (RBAC):
 * - Chặn tuyệt đối người dùng chưa đăng nhập xem dữ liệu hệ thống (trả 401 cho API, chuyển hướng /login cho trang).
 * - Kiểm soát quyền truy cập theo vai trò ADMIN / OPERATOR / STAFF.
 * - Chỉ giữ công khai đúng cổng Magic Link học viên (/book/[magicToken]) và luồng đăng nhập (/login, /api/auth/*).
 */
export async function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;

  if (isPublicPath(pathname)) {
    return NextResponse.next();
  }

  const token = req.cookies.get(SESSION_COOKIE_NAME)?.value;
  const user = await verifySessionToken(token);

  // Chưa đăng nhập -> chặn ngay lập tức
  if (!user) {
    if (pathname.startsWith("/api/")) {
      return NextResponse.json(
        { code: "UNAUTHORIZED", error: "Vui lòng đăng nhập để truy cập dữ liệu hệ thống." },
        { status: 401 }
      );
    }
    const loginUrl = new URL("/login", req.url);
    loginUrl.searchParams.set("next", pathname);
    return NextResponse.redirect(loginUrl);
  }

  // Học viên không bao giờ được vào các trang/API nội bộ
  if (user.role === "STUDENT") {
    if (pathname.startsWith("/api/")) {
      return NextResponse.json(
        { code: "FORBIDDEN", error: "Tài khoản học viên không có quyền truy cập khu vực nội bộ." },
        { status: 403 }
      );
    }
    return NextResponse.redirect(new URL("/login?error=student_use_magic_link", req.url));
  }

  // Phân quyền theo vai trò cho các trang quản trị
  if (pathname.startsWith("/admin") && user.role !== "ADMIN") {
    return NextResponse.redirect(new URL(user.role === "STAFF" ? "/trainer" : "/operator", req.url));
  }
  if ((pathname.startsWith("/operator") || pathname.startsWith("/reports")) && user.role === "STAFF") {
    return NextResponse.redirect(new URL("/trainer", req.url));
  }

  // Phân quyền API nhạy cảm
  if (
    (pathname.startsWith("/api/users") ||
      pathname.startsWith("/api/audit-logs") ||
      pathname.startsWith("/api/zoom-pool")) &&
    user.role === "STAFF"
  ) {
    return NextResponse.json(
      { code: "FORBIDDEN", error: "Bạn không có quyền truy cập tài nguyên quản trị này." },
      { status: 403 }
    );
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
