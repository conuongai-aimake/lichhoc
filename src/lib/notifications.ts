import { loadEnv } from "@/config/env";

export interface ReminderPayload {
  sessionId: string;
  recipientEmail: string;
  recipientName: string;
  sessionTitle: string;
  startTimeGmt7: string;
  zoomUrl: string;
  zoomPasscode: string;
  channels: Array<"EMAIL" | "ZALO_ZNS" | "TELEGRAM">;
}

/**
 * SRS FR-12: Kênh nhắc nhở đa tầng (Email / Zalo ZNS / Telegram) trước 30 phút kèm nút vào thẳng phòng Zoom.
 */
export async function dispatchMultiChannelReminder(payload: ReminderPayload) {
  const env = loadEnv();
  const results: Array<{ channel: string; status: "SENT" | "MOCK_SKIPPED" | "FAILED" }> = [];

  const webhookMap: Record<string, string> = {
    EMAIL: env.REMINDER_EMAIL_WEBHOOK_URL,
    ZALO_ZNS: env.REMINDER_ZALO_ZNS_WEBHOOK_URL,
    TELEGRAM: env.REMINDER_TELEGRAM_WEBHOOK_URL,
  };

  for (const channel of payload.channels) {
    const url = webhookMap[channel];
    if (!url) {
      results.push({ channel, status: "MOCK_SKIPPED" });
      continue;
    }
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          channel,
          title: `Nhắc lịch trước 30 phút: ${payload.sessionTitle}`,
          ...payload,
        }),
      });
      results.push({ channel, status: res.ok ? "SENT" : "FAILED" });
    } catch (err) {
      console.warn(
        `[REMINDER_DISPATCH_ERROR] channel=${channel} session=${payload.sessionId} cause=${err instanceof Error ? err.message : String(err)}`
      );
      results.push({ channel, status: "FAILED" });
    }
  }

  return results;
}
