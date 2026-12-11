import { NextResponse } from "next/server";
import { loadEnv } from "@/config/env";

/**
 * Bắt đầu luồng đăng nhập Google OAuth cho người dùng nội bộ (Admin / Operator / Trainer).
 * Tái sử dụng redirect URI `/api/auth/google-calendar/callback` đã đăng ký sẵn trên Google Cloud Console
 * với `state=login:<nextPath>`.
 */
export async function GET(req: Request) {
  const env = loadEnv();
  const { searchParams } = new URL(req.url);
  const nextPath = searchParams.get("next") || "/";
  const safeNext = nextPath.startsWith("/") && !nextPath.startsWith("//") ? nextPath : "/";

  if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET) {
    return NextResponse.redirect(
      new URL("/login?error=oauth_not_configured", req.url)
    );
  }

  const origin = new URL(req.url).origin;
  const redirectUri = `${(origin || env.NEXT_PUBLIC_APP_URL).replace(/\/$/, "")}/api/auth/google-calendar/callback`;

  const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  url.searchParams.set("client_id", env.GOOGLE_CLIENT_ID);
  url.searchParams.set("redirect_uri", redirectUri);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", "openid email profile");
  url.searchParams.set("prompt", "select_account");
  url.searchParams.set("state", `login:${safeNext}`);

  return NextResponse.redirect(url.toString());
}
