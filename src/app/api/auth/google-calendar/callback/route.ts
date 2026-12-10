import { NextResponse } from "next/server";
import { loadEnv } from "@/config/env";

/**
 * Bước 2 OAuth 2.0 callback: Đổi authorization code lấy refresh_token để gắn vào Secret
 * `GOOGLE_SHARED_CALENDAR_REFRESH_TOKEN` trên Cloudflare Workers.
 */
export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const code = searchParams.get("code");
  if (!code) {
    return NextResponse.json({ error: "Thiếu mã xác thực code từ Google" }, { status: 400 });
  }

  const env = loadEnv();
  const redirectUri = `${env.NEXT_PUBLIC_APP_URL.replace(/\/$/, "")}/api/auth/google-calendar/callback`;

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

  const data = (await tokenRes.json()) as { refresh_token?: string; error?: string; error_description?: string };
  if (!tokenRes.ok || !data.refresh_token) {
    return NextResponse.json(
      {
        error: "Không lấy được refresh_token từ Google",
        detail: data.error_description ?? data.error ?? "Hãy thử lại với prompt=consent",
      },
      { status: 400 }
    );
  }

  return new NextResponse(
    `<!doctype html><html lang="vi"><body style="font-family:sans-serif;max-width:640px;margin:40px auto;padding:20px">
      <h2>Kết nối Google Calendar OAuth thành công!</h2>
      <p>Copy chuỗi <strong>GOOGLE_SHARED_CALENDAR_REFRESH_TOKEN</strong> bên dưới và dán vào Cloudflare Worker <code>lichhoc</code> → Settings → Variables and Secrets (Type: <strong>Secret</strong>):</p>
      <textarea readonly style="width:100%;height:110px;padding:10px;font-family:monospace">${data.refresh_token}</textarea>
      <p style="color:#475569;font-size:13px">Sau khi gắn Secret này, mọi buổi học sẽ tự động gửi Calendar Invite và hiện thẳng lên lịch cá nhân của cả Học viên lẫn Giảng viên!</p>
    </body></html>`,
    { headers: { "Content-Type": "text/html; charset=utf-8" } }
  );
}
