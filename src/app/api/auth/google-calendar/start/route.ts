import { NextResponse } from "next/server";
import { loadEnv } from "@/config/env";

/**
 * Bước 1 OAuth 2.0 cho tài khoản Gmail quản trị (ví dụ conuongai@gmail.com)
 * để cấp GOOGLE_SHARED_CALENDAR_REFRESH_TOKEN — cho phép gửi Calendar Invite (attendees)
 * hiện trực tiếp lên Google Calendar cá nhân của CẢ Học viên và Giảng viên.
 */
export async function GET(req: Request) {
  const env = loadEnv();
  if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET) {
    return NextResponse.json(
      {
        error:
          "Chưa cấu hình GOOGLE_CLIENT_ID và GOOGLE_CLIENT_SECRET trên Cloudflare Workers Settings.",
      },
      { status: 400 }
    );
  }

  const origin = new URL(req.url).origin;
  const redirectUri = `${(origin || env.NEXT_PUBLIC_APP_URL).replace(/\/$/, "")}/api/auth/google-calendar/callback`;
  const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  url.searchParams.set("client_id", env.GOOGLE_CLIENT_ID);
  url.searchParams.set("redirect_uri", redirectUri);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", "https://www.googleapis.com/auth/calendar");
  url.searchParams.set("access_type", "offline");
  url.searchParams.set("prompt", "consent");

  return NextResponse.redirect(url.toString());
}
