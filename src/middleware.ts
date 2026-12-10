import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE_NAME, userHasAnyRole, userHasRole, verifySessionToken } from "@/lib/session";

const PUBLIC_PATHS = ["/login", "/api/auth/", "/book/", "/api/booking/", "/api/reschedule", "/api/webhooks/", "/api/cron/"];

function isPublicPath(pathname: string): boolean {
  if (pathname.startsWith("/_next/") || pathname.startsWith("/favicon")) return true;
  return PUBLIC_PATHS.some((p) => pathname === p || pathname.startsWith(p));
}

/**
 * 🔴 BLOCKER Bảo mật & Phân quyền (RBAC — hỗ trợ đa vai trò: vd ADMIN + STAFF):
 * - Chặn tuyệt đối người dùng chưa đăng nhập xem dữ liệu hệ thống (trả 401 cho API, chuyển hướng /login cho trang).
 * - Kiểm soát quyền truy cập dựa trên tập vai trò `roles[]` của tài khoản.
 */
export async function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;

  if (isPublicPath(pathname)) {
    return NextResponse.next();
  }

  const token = req.cookies.get(SESSION_COOKIE_NAME)?.value;
  const user = await verifySessionToken(token);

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

  const hasInternalRole = userHasAnyRole(user, ["ADMIN", "OPERATOR", "STAFF"]);
  if (!hasInternalRole) {
    if (pathname.startsWith("/api/")) {
      return NextResponse.json(
        { code: "FORBIDDEN", error: "Tài khoản học viên không có quyền truy cập khu vực nội bộ." },
        { status: 403 }
      );
    }
    return NextResponse.redirect(new URL("/login?error=student_use_magic_link", req.url));
  }

  if (pathname.startsWith("/admin") && !userHasRole(user, "ADMIN")) {
    return NextResponse.redirect(
      new URL(userHasRole(user, "OPERATOR") ? "/operator" : "/trainer", req.url)
    );
  }
  if (
    pathname.startsWith("/operator") &&
    !userHasAnyRole(user, ["ADMIN", "OPERATOR"])
  ) {
    return NextResponse.redirect(new URL("/trainer", req.url));
  }
  if (
    pathname.startsWith("/reports") &&
    !userHasAnyRole(user, ["ADMIN", "OPERATOR", "STAFF"])
  ) {
    return NextResponse.redirect(new URL("/login", req.url));
  }

  if (
    (pathname.startsWith("/api/users") ||
      pathname.startsWith("/api/audit-logs") ||
      pathname.startsWith("/api/zoom-pool") ||
      pathname.startsWith("/api/reminders")) &&
    !userHasAnyRole(user, ["ADMIN", "OPERATOR"])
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
