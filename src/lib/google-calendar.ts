import crypto from "crypto";
import { decryptSecret } from "./crypto";
import { formatGmt7, formatInTimezone } from "./timezone";
import { loadEnv } from "@/config/env";

export interface CalendarSyncSessionInput {
  sessionId: string;
  title: string;
  startTimeUtc: Date;
  endTimeUtc: Date;
  studentEmail: string;
  studentName: string;
  studentTimezone: string;
  trainerEmail: string;
  trainerName: string;
  trainerGoogleRefreshTokenEncrypted?: string | null;
  taskNames: string[];
  zoomUrl: string;
  zoomPasscode: string;
  zoomHostKeyEncrypted: string;
}

export interface CalendarSyncResult {
  studentCalendarEventId: string;
  trainerCalendarEventId: string;
  mode: "GOOGLE_API" | "MOCK";
  studentEventPreview: {
    summary: string;
    description: string;
    remindersMinutes: number[];
  };
  trainerEventPreview: {
    summary: string;
    description: string;
    remindersMinutes: number[];
  };
}

async function refreshGoogleAccessToken(refreshToken: string): Promise<string | null> {
  const env = loadEnv();
  const clientId = env.GOOGLE_CLIENT_ID;
  const clientSecret = env.GOOGLE_CLIENT_SECRET;
  if (!clientId || !clientSecret) return null;

  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: refreshToken,
      grant_type: "refresh_token",
    }),
  });

  if (!res.ok) return null;
  const data = (await res.json()) as { access_token?: string };
  return data.access_token ?? null;
}

async function createGoogleCalendarEvent(params: {
  accessToken: string;
  summary: string;
  description: string;
  startTimeUtc: Date;
  endTimeUtc: Date;
  attendees: Array<{ email: string }>;
  remindersMinutes: number[];
}): Promise<string | null> {
  const res = await fetch(
    "https://www.googleapis.com/calendar/v3/calendars/primary/events?sendUpdates=all",
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${params.accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        summary: params.summary,
        description: params.description,
        start: { dateTime: params.startTimeUtc.toISOString(), timeZone: "UTC" },
        end: { dateTime: params.endTimeUtc.toISOString(), timeZone: "UTC" },
        attendees: params.attendees,
        reminders: {
          useDefault: false,
          overrides: params.remindersMinutes.map((minutes) => ({
            method: "popup",
            minutes,
          })),
        },
      }),
    }
  );

  if (!res.ok) return null;
  const created = (await res.json()) as { id?: string };
  return created.id ?? null;
}

/**
 * SRS FR-11: Tạo & cập nhật sự kiện Google Calendar tách biệt nội dung & nhắc nhở:
 * - Học viên: Tên buổi, Trainer, Link Zoom + Passcode, giờ khách + giờ GMT+7; nhắc 120p & 15p.
 * - Trainer: Thêm danh sách đầu việc, hồ sơ học viên, và Host Key (6 số, chỉ giải mã cho đúng Trainer); nhắc 10p.
 * Tự động gọi Google Calendar API v3 khi có đủ OAuth credentials + refresh_token; fallback Mock an toàn khi local.
 */
export async function syncSessionToGoogleCalendar(
  input: CalendarSyncSessionInput
): Promise<CalendarSyncResult> {
  const hostKeyPlain = decryptSecret(input.zoomHostKeyEncrypted);

  const studentDescription = [
    `Buổi học: ${input.title}`,
    `Giảng viên / Mentor: ${input.trainerName}`,
    `Link phòng One Zoom: ${input.zoomUrl}`,
    `Passcode: ${input.zoomPasscode}`,
    `Thời gian (${input.studentTimezone}): ${formatInTimezone(input.startTimeUtc, input.studentTimezone)}`,
    `Giờ Việt Nam: ${formatGmt7(input.startTimeUtc)}`,
  ].join("\n");

  const trainerDescription = [
    `[NỘI BỘ GIẢNG VIÊN] ${input.title}`,
    `Học viên: ${input.studentName} (${input.studentEmail})`,
    `Danh sách hạng mục việc: ${input.taskNames.join(" -> ")}`,
    `Link One Zoom: ${input.zoomUrl} | Passcode: ${input.zoomPasscode}`,
    `HOST KEY (6 số - BẢO MẬT): ${hostKeyPlain}`,
    `Giờ Việt Nam: ${formatGmt7(input.startTimeUtc)}`,
  ].join("\n");

  const studentSummary = input.title;
  const trainerSummary = `[Coaching] ${input.title} — ${input.studentName}`;

  const env = loadEnv();
  if (
    env.GOOGLE_CLIENT_ID &&
    env.GOOGLE_CLIENT_SECRET &&
    input.trainerGoogleRefreshTokenEncrypted
  ) {
    try {
      const refreshToken = decryptSecret(input.trainerGoogleRefreshTokenEncrypted);
      const accessToken = await refreshGoogleAccessToken(refreshToken);
      if (accessToken) {
        const [trainerEventId, studentEventId] = await Promise.all([
          createGoogleCalendarEvent({
            accessToken,
            summary: trainerSummary,
            description: trainerDescription,
            startTimeUtc: input.startTimeUtc,
            endTimeUtc: input.endTimeUtc,
            attendees: [{ email: input.trainerEmail }],
            remindersMinutes: [10],
          }),
          createGoogleCalendarEvent({
            accessToken,
            summary: studentSummary,
            description: studentDescription,
            startTimeUtc: input.startTimeUtc,
            endTimeUtc: input.endTimeUtc,
            attendees: [{ email: input.studentEmail }],
            remindersMinutes: [120, 15],
          }),
        ]);

        if (trainerEventId && studentEventId) {
          return {
            studentCalendarEventId: studentEventId,
            trainerCalendarEventId: trainerEventId,
            mode: "GOOGLE_API",
            studentEventPreview: {
              summary: studentSummary,
              description: studentDescription,
              remindersMinutes: [120, 15],
            },
            trainerEventPreview: {
              summary: trainerSummary,
              description: trainerDescription,
              remindersMinutes: [10],
            },
          };
        }
      }
    } catch (err) {
      console.warn(
        `[GCAL_SYNC_FALLBACK] session=${input.sessionId} cause=${err instanceof Error ? err.message : String(err)}`
      );
    }
  }

  return {
    studentCalendarEventId: `gcal_stu_${crypto.randomBytes(6).toString("hex")}`,
    trainerCalendarEventId: `gcal_trn_${crypto.randomBytes(6).toString("hex")}`,
    mode: "MOCK",
    studentEventPreview: {
      summary: studentSummary,
      description: studentDescription,
      remindersMinutes: [120, 15],
    },
    trainerEventPreview: {
      summary: trainerSummary,
      description: trainerDescription,
      remindersMinutes: [10],
    },
  };
}
