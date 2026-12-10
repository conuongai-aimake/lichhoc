import { loadEnv } from "@/config/env";
import { formatGmt7 } from "./timezone";

export interface MagicLinkEmailInput {
  toEmail: string;
  studentName: string;
  programName: string;
  startDateUtc: Date;
  endDateUtc: Date;
  magicLinkUrl: string;
  isRegenerated?: boolean;
}

export interface MagicLinkEmailResult {
  sent: boolean;
  provider: "RESEND" | "WEBHOOK" | "MANUAL_GMAIL_FALLBACK";
  gmailComposeUrl: string;
  error?: string;
}

function buildGmailComposeUrl(to: string, subject: string, body: string): string {
  const url = new URL("https://mail.google.com/mail/");
  url.searchParams.set("view", "cm");
  url.searchParams.set("fs", "1");
  url.searchParams.set("to", to);
  url.searchParams.set("su", subject);
  url.searchParams.set("body", body);
  return url.toString();
}

/**
 * Gửi email chứa Magic Link riêng tư đến Học viên để học viên lưu lại và dễ dàng tìm lại bất cứ lúc nào.
 * Hỗ trợ theo thứ tự ưu tiên:
 * 1. Resend API (`RESEND_API_KEY`)
 * 2. Email Webhook (`REMINDER_EMAIL_WEBHOOK_URL` — n8n / Make / Apps Script)
 * 3. Fallback `gmailComposeUrl` điền sẵn nội dung để CSKH gửi 1 chạm từ Gmail nếu chưa cấu hình mail server.
 */
export async function sendMagicLinkEmail(
  input: MagicLinkEmailInput
): Promise<MagicLinkEmailResult> {
  const env = loadEnv();
  const subject = input.isRegenerated
    ? `[Cấp lại] Link đặt & quản lý lịch học — ${input.programName}`
    : `[Lịch học cá nhân] Magic Link chương trình ${input.programName}`;

  const startStr = formatGmt7(input.startDateUtc);
  const endStr = formatGmt7(input.endDateUtc);

  const plainText = [
    `Chào ${input.studentName},`,
    ``,
    `Hồ sơ chương trình "${input.programName}" của bạn đã được kích hoạt.`,
    `• Thời hạn gói: ${startStr} → ${endStr}`,
    `• Link đặt & quản lý lịch học riêng tư (Magic Link):`,
    input.magicLinkUrl,
    ``,
    `Lưu ý: Vui lòng đánh dấu sao (Star) hoặc lưu lại email này để thuận tiện tìm lại link lịch học, link phòng Zoom và thao tác dời lịch bất cứ khi nào cần.`,
    ``,
    `Trân trọng,`,
    `Đội ngũ Hỗ trợ & Điều phối Chương trình`,
  ].join("\n");

  const html = `
    <div style="font-family:sans-serif;max-width:600px;margin:0 auto;padding:24px;border:1px solid #e2e8f0;border-radius:16px;color:#0f172a">
      <h2 style="margin:0 0 12px;color:#3730a3">Chào ${input.studentName},</h2>
      <p style="font-size:14px;line-height:1.6">
        Hồ sơ chương trình <strong>${input.programName}</strong> của bạn đã sẵn sàng.
        <br/>Thời hạn gói: <strong>${startStr}</strong> → <strong>${endStr}</strong>
      </p>
      <div style="margin:24px 0;text-align:center">
        <a href="${input.magicLinkUrl}" style="display:inline-block;background:#4f46e5;color:#ffffff;text-decoration:none;font-weight:bold;padding:12px 24px;border-radius:10px;font-size:14px">
          Mở Cổng Lịch Học Cá Nhân
        </a>
      </div>
      <p style="font-size:12px;color:#475569;word-break:break-all">
        Hoặc copy đường dẫn trực tiếp:<br/>
        <a href="${input.magicLinkUrl}">${input.magicLinkUrl}</a>
      </p>
      <div style="margin-top:20px;padding:12px;background:#f8fafc;border-radius:10px;font-size:12px;color:#334155">
        💡 <strong>Mẹo nhỏ:</strong> Bạn hãy lưu hoặc gắn sao (Star) email này để dễ dàng tìm lại Magic Link, link phòng Zoom và thao tác dời lịch khi cần.
      </div>
    </div>
  `;

  const gmailComposeUrl = buildGmailComposeUrl(input.toEmail, subject, plainText);

  if (env.RESEND_API_KEY) {
    try {
      const res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${env.RESEND_API_KEY}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          from: env.EMAIL_FROM,
          to: [input.toEmail],
          subject,
          html,
          text: plainText,
        }),
      });
      if (res.ok) {
        return { sent: true, provider: "RESEND", gmailComposeUrl };
      }
      const errText = await res.text();
      console.warn(`[EMAIL_RESEND_ERROR] HTTP ${res.status}: ${errText.slice(0, 160)}`);
      return {
        sent: false,
        provider: "RESEND",
        gmailComposeUrl,
        error: `Resend HTTP ${res.status}`,
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.warn(`[EMAIL_RESEND_EXCEPTION] ${msg}`);
      return { sent: false, provider: "RESEND", gmailComposeUrl, error: msg };
    }
  }

  if (env.REMINDER_EMAIL_WEBHOOK_URL) {
    try {
      const res = await fetch(env.REMINDER_EMAIL_WEBHOOK_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: "MAGIC_LINK",
          to: input.toEmail,
          subject,
          text: plainText,
          html,
          magicLinkUrl: input.magicLinkUrl,
          studentName: input.studentName,
          programName: input.programName,
        }),
      });
      if (res.ok) {
        return { sent: true, provider: "WEBHOOK", gmailComposeUrl };
      }
      return {
        sent: false,
        provider: "WEBHOOK",
        gmailComposeUrl,
        error: `Email Webhook HTTP ${res.status}`,
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.warn(`[EMAIL_WEBHOOK_EXCEPTION] ${msg}`);
      return { sent: false, provider: "WEBHOOK", gmailComposeUrl, error: msg };
    }
  }

  return {
    sent: false,
    provider: "MANUAL_GMAIL_FALLBACK",
    gmailComposeUrl,
  };
}
