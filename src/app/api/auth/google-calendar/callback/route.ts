import { NextResponse } from "next/server";
import { loadEnv } from "@/config/env";
import { prisma } from "@/lib/db";
import {
  isBootstrapAdminEmail,
  normalizeUserRoles,
  pickPrimaryRole,
  SESSION_COOKIE_NAME,
  signSessionToken,
  type SessionRole,
} from "@/lib/session";

/**
 * Callback OAuth 2.0 dùng chung cho 2 luồng:
 * 1. `state=login:<nextPath>` -> Đăng nhập người dùng nội bộ (kiểm tra email tồn tại & ACTIVE trong DB, cấp cookie HttpOnly).
 * 2. Không có prefix `login:` -> Lấy Refresh Token cho kết nối Google Calendar.
 */
export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const code = searchParams.get("code");
  const state = searchParams.get("state") ?? "";
  const origin = new URL(req.url).origin;

  if (!code) {
    return NextResponse.redirect(new URL("/login?error=missing_code", origin));
  }

  const env = loadEnv();
  const redirectUri = `${(origin || env.NEXT_PUBLIC_APP_URL).replace(/\/$/, "")}/api/auth/google-calendar/callback`;

  const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: env.GOOGLE_CLIENT_ID,
      client_secret: env.GOOGLE_CLIENT_SECRET,
      redirect_uri: redirectUri,
      grant_type: "authorization_code",
    }),
  });

  const tokenData = (await tokenRes.json()) as {
    access_token?: string;
    refresh_token?: string;
    error?: string;
    error_description?: string;
  };

  if (!tokenRes.ok || !tokenData.access_token) {
    if (state.startsWith("login:")) {
      return NextResponse.redirect(new URL("/login?error=oauth_exchange_failed", origin));
    }
    return NextResponse.json(
      { error: "Không lấy được token từ Google", detail: tokenData.error_description ?? tokenData.error },
      { status: 400 }
    );
  }

  // Luồng 1: Đăng nhập người dùng nội bộ (Admin / Operator / Trainer)
  if (state.startsWith("login:")) {
    const nextPath = state.slice("login:".length) || "/";
    const userInfoRes = await fetch("https://www.googleapis.com/oauth2/v2/userinfo", {
      headers: { Authorization: `Bearer ${tokenData.access_token}` },
    });
    const profile = (await userInfoRes.json()) as { email?: string; name?: string };
    const email = profile.email?.trim().toLowerCase();

    if (!email) {
      return NextResponse.redirect(new URL("/login?error=no_email", origin));
    }

    const dbUser = await prisma.user.findUnique({ where: { email } });
    const isBootstrapAdmin = isBootstrapAdminEmail(email);

    // Chặn tuyệt đối tài khoản lạ chưa được tạo trong hệ thống hoặc đã bị vô hiệu hóa
    if (!dbUser && !isBootstrapAdmin) {
      return NextResponse.redirect(new URL("/login?error=unregistered", origin));
    }
    if (dbUser && dbUser.status === "INACTIVE" && !isBootstrapAdmin) {
      return NextResponse.redirect(new URL("/login?error=inactive", origin));
    }
    const roles = normalizeUserRoles(
      (dbUser?.role as SessionRole) ?? "ADMIN",
      dbUser?.roles,
      email
    );
    const hasInternalRole = roles.some((r) => r === "ADMIN" || r === "OPERATOR" || r === "STAFF");
    const effectiveRole = pickPrimaryRole(roles);

    // Nếu là Học viên đã có hồ sơ ghi danh (Magic Link) -> cấp phiên STUDENT và đưa thẳng tới lịch học cá nhân `/book/<magicToken>`
    if (!hasInternalRole && dbUser) {
      const studentEnrollment = await prisma.enrollment.findFirst({
        where: { studentId: dbUser.id },
        orderBy: { createdAt: "desc" },
        select: { magicToken: true },
      });

      if (!studentEnrollment) {
        return NextResponse.redirect(new URL("/login?error=student_use_magic_link", origin));
      }

      const studentToken = await signSessionToken({
        userId: dbUser.id,
        email,
        fullName: dbUser.fullName,
        role: "STUDENT",
        roles: ["STUDENT"],
      });

      const res = NextResponse.redirect(new URL(`/book/${studentEnrollment.magicToken}`, origin));
      res.cookies.set(SESSION_COOKIE_NAME, studentToken, {
        httpOnly: true,
        secure: origin.startsWith("https://"),
        sameSite: "lax",
        path: "/",
        maxAge: 7 * 24 * 60 * 60,
      });
      return res;
    }

    const sessionToken = await signSessionToken({
      userId: dbUser?.id ?? `bootstrap_${email}`,
      email,
      fullName: dbUser?.fullName ?? profile.name ?? email,
      role: effectiveRole,
      roles,
    });

    const defaultLanding = roles.includes("ADMIN")
      ? nextPath
      : roles.includes("OPERATOR")
      ? "/operator"
      : "/trainer";

    const res = NextResponse.redirect(new URL(defaultLanding, origin));
    res.cookies.set(SESSION_COOKIE_NAME, sessionToken, {
      httpOnly: true,
      secure: origin.startsWith("https://"),
      sameSite: "lax",
      path: "/",
      maxAge: 7 * 24 * 60 * 60,
    });
    return res;
  }

  // Luồng 2: Lấy refresh_token cho Google Calendar
  if (!tokenData.refresh_token) {
    return NextResponse.json(
      { error: "Không lấy được refresh_token từ Google. Hãy thử lại với prompt=consent." },
      { status: 400 }
    );
  }

  return new NextResponse(
    `<!doctype html><html lang="vi"><body style="font-family:sans-serif;max-width:640px;margin:40px auto;padding:20px">
      <h2>Kết nối Google Calendar OAuth thành công!</h2>
      <p>Copy chuỗi <strong>GOOGLE_SHARED_CALENDAR_REFRESH_TOKEN</strong> bên dưới và dán vào Cloudflare Worker <code>lichhoc</code> → Settings → Variables and Secrets (Type: <strong>Secret</strong>):</p>
      <textarea readonly style="width:100%;height:110px;padding:10px;font-family:monospace">${tokenData.refresh_token}</textarea>
    </body></html>`,
    { headers: { "Content-Type": "text/html; charset=utf-8" } }
  );
}
