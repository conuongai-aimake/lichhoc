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
  sharedCalendarEventId?: string;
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

export interface SharedCalendarWorkInput {
  title: string;
  category: "COACHING_1_1" | "GROUP_COACHING" | "COHORT_EVENT" | "STAFF_WORK" | "OVERTIME_ALERT";
  startTimeUtc: Date;
  endTimeUtc: Date;
  descriptionLines: string[];
  attendeeEmails?: string[];
  remindersMinutes?: number[];
  location?: string;
}

export interface SharedCalendarSyncResponse {
  synced: boolean;
  mode: "SERVICE_ACCOUNT" | "OAUTH_REFRESH_TOKEN" | "MOCK_PENDING_CREDENTIALS";
  calendarId: string;
  calendarName: string;
  eventId: string;
  htmlLink?: string;
  payloadPreview: {
    summary: string;
    description: string;
    remindersMinutes: number[];
  };
}

function base64UrlEncode(input: Uint8Array | string): string {
  const bytes = typeof input === "string" ? new TextEncoder().encode(input) : input;
  return Buffer.from(bytes)
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

function pemToArrayBuffer(pem: string): ArrayBuffer {
  const clean = pem
    .replace(/-----BEGIN PRIVATE KEY-----/g, "")
    .replace(/-----END PRIVATE KEY-----/g, "")
    .replace(/\s+/g, "");
  const buf = Buffer.from(clean, "base64");
  return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
}

/**
 * Ký JWT RS256 bằng WebCrypto (tương thích cả Cloudflare Workers `workerd` lẫn Node.js)
 * để lấy Access Token cho Google Service Account ghi vào Lịch chung "Freedom – Lịch chung".
 */
async function getServiceAccountAccessToken(serviceAccountJson: string): Promise<string | null> {
  try {
    const sa = JSON.parse(serviceAccountJson) as {
      client_email?: string;
      private_key?: string;
      token_uri?: string;
    };
    if (!sa.client_email || !sa.private_key) return null;

    const now = Math.floor(Date.now() / 1000);
    const header = base64UrlEncode(JSON.stringify({ alg: "RS256", typ: "JWT" }));
    const claimSet = base64UrlEncode(
      JSON.stringify({
        iss: sa.client_email,
        scope: "https://www.googleapis.com/auth/calendar",
        aud: sa.token_uri ?? "https://oauth2.googleapis.com/token",
        iat: now,
        exp: now + 3600,
      })
    );
    const unsigned = `${header}.${claimSet}`;

    const key = await crypto.webcrypto.subtle.importKey(
      "pkcs8",
      pemToArrayBuffer(sa.private_key),
      { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
      false,
      ["sign"]
    );
    const signature = await crypto.webcrypto.subtle.sign(
      "RSASSA-PKCS1-v1_5",
      key,
      new TextEncoder().encode(unsigned)
    );
    const assertion = `${unsigned}.${base64UrlEncode(new Uint8Array(signature))}`;

    const res = await fetch(sa.token_uri ?? "https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
        assertion,
      }),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { access_token?: string };
    return data.access_token ?? null;
  } catch (err) {
    console.warn(
      `[GCAL_SA_TOKEN_ERROR] Không lấy được Service Account token: ${err instanceof Error ? err.message : String(err)}`
    );
    return null;
  }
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
  calendarId?: string;
  summary: string;
  description: string;
  location?: string;
  startTimeUtc: Date;
  endTimeUtc: Date;
  attendees: Array<{ email: string }>;
  remindersMinutes: number[];
}): Promise<{ id: string; htmlLink?: string } | null> {
  const targetCal = encodeURIComponent(params.calendarId ?? "primary");
  const res = await fetch(
    `https://www.googleapis.com/calendar/v3/calendars/${targetCal}/events?sendUpdates=all`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${params.accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        summary: params.summary,
        description: params.description,
        ...(params.location ? { location: params.location } : {}),
        start: { dateTime: params.startTimeUtc.toISOString(), timeZone: "UTC" },
        end: { dateTime: params.endTimeUtc.toISOString(), timeZone: "UTC" },
        ...(params.attendees.length > 0 ? { attendees: params.attendees } : {}),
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
  const created = (await res.json()) as { id?: string; htmlLink?: string };
  return created.id ? { id: created.id, htmlLink: created.htmlLink } : null;
}

/**
 * Kiểm tra trạng thái kết nối tới Lịch chung "Freedom – Lịch chung".
 */
export function getSharedCalendarStatus() {
  const env = loadEnv();
  const cid = Buffer.from(env.GOOGLE_SHARED_CALENDAR_ID, "utf8").toString("base64");
  const mode: SharedCalendarSyncResponse["mode"] = env.GOOGLE_SERVICE_ACCOUNT_JSON
    ? "SERVICE_ACCOUNT"
    : env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET && env.GOOGLE_SHARED_CALENDAR_REFRESH_TOKEN
    ? "OAUTH_REFRESH_TOKEN"
    : "MOCK_PENDING_CREDENTIALS";

  return {
    calendarId: env.GOOGLE_SHARED_CALENDAR_ID,
    calendarName: env.GOOGLE_SHARED_CALENDAR_NAME,
    mode,
    isLiveConfigured: mode !== "MOCK_PENDING_CREDENTIALS",
    openCalendarUrl: `https://calendar.google.com/calendar/u/0/r?cid=${encodeURIComponent(cid)}`,
  };
}

/**
 * Đồng bộ trực tiếp công việc, buổi học hoặc cảnh báo/thông báo vào Lịch chung ("Freedom – Lịch chung")
 * mà toàn bộ Staff đã tham gia.
 * 🔴 BLOCKER bảo mật: Tuyệt đối KHÔNG đưa Zoom Host Key vào mô tả của lịch chung.
 */
export async function syncWorkEventToSharedCalendar(
  input: SharedCalendarWorkInput
): Promise<SharedCalendarSyncResponse> {
  const env = loadEnv();
  const status = getSharedCalendarStatus();
  const prefixMap: Record<SharedCalendarWorkInput["category"], string> = {
    COACHING_1_1: "[1:1 Coaching]",
    GROUP_COACHING: "[Group Coaching]",
    COHORT_EVENT: "[Sự kiện Cohort]",
    STAFF_WORK: "[Công việc Staff]",
    OVERTIME_ALERT: "[CẢNH BÁO OVERTIME / ĐÈ CA]",
  };

  const summary = `${prefixMap[input.category]} ${input.title}`;
  const description = [
    ...input.descriptionLines,
    `Giờ Việt Nam: ${formatGmt7(input.startTimeUtc)} → ${formatGmt7(input.endTimeUtc)}`,
    `Đồng bộ tự động từ Hybrid Coaching Orchestrator → ${status.calendarName}`,
  ].join("\n");

  const remindersMinutes =
    input.remindersMinutes ??
    (input.category === "OVERTIME_ALERT"
      ? [0, 5]
      : input.category === "COHORT_EVENT"
      ? [60, 15]
      : [30, 10]);

  let accessToken: string | null = null;
  if (status.mode === "SERVICE_ACCOUNT" && env.GOOGLE_SERVICE_ACCOUNT_JSON) {
    accessToken = await getServiceAccountAccessToken(env.GOOGLE_SERVICE_ACCOUNT_JSON);
  } else if (status.mode === "OAUTH_REFRESH_TOKEN" && env.GOOGLE_SHARED_CALENDAR_REFRESH_TOKEN) {
    accessToken = await refreshGoogleAccessToken(env.GOOGLE_SHARED_CALENDAR_REFRESH_TOKEN);
  }

  if (accessToken) {
    try {
      const created = await createGoogleCalendarEvent({
        accessToken,
        calendarId: status.calendarId,
        summary,
        description,
        location: input.location,
        startTimeUtc: input.startTimeUtc,
        endTimeUtc: input.endTimeUtc,
        attendees: (input.attendeeEmails ?? []).map((email) => ({ email })),
        remindersMinutes,
      });
      if (created) {
        return {
          synced: true,
          mode: status.mode,
          calendarId: status.calendarId,
          calendarName: status.calendarName,
          eventId: created.id,
          htmlLink: created.htmlLink,
          payloadPreview: { summary, description, remindersMinutes },
        };
      }
    } catch (err) {
      console.warn(
        `[GCAL_SHARED_SYNC_ERROR] calendar=${status.calendarId} cause=${err instanceof Error ? err.message : String(err)}`
      );
    }
  }

  return {
    synced: false,
    mode: "MOCK_PENDING_CREDENTIALS",
    calendarId: status.calendarId,
    calendarName: status.calendarName,
    eventId: `gcal_shared_${crypto.randomBytes(6).toString("hex")}`,
    payloadPreview: { summary, description, remindersMinutes },
  };
}

/**
 * Hủy sự kiện trên Lịch chung khi công việc / lịch sự kiện của nhân sự bị hủy.
 */
export async function cancelSharedCalendarEvent(eventId: string): Promise<boolean> {
  const env = loadEnv();
  const status = getSharedCalendarStatus();
  if (!eventId || eventId.startsWith("gcal_shared_")) return false;

  let accessToken: string | null = null;
  if (status.mode === "SERVICE_ACCOUNT" && env.GOOGLE_SERVICE_ACCOUNT_JSON) {
    accessToken = await getServiceAccountAccessToken(env.GOOGLE_SERVICE_ACCOUNT_JSON);
  } else if (status.mode === "OAUTH_REFRESH_TOKEN" && env.GOOGLE_SHARED_CALENDAR_REFRESH_TOKEN) {
    accessToken = await refreshGoogleAccessToken(env.GOOGLE_SHARED_CALENDAR_REFRESH_TOKEN);
  }
  if (!accessToken) return false;

  try {
    const cal = encodeURIComponent(status.calendarId);
    const res = await fetch(
      `https://www.googleapis.com/calendar/v3/calendars/${cal}/events/${encodeURIComponent(eventId)}?sendUpdates=all`,
      {
        method: "DELETE",
        headers: { Authorization: `Bearer ${accessToken}` },
      }
    );
    return res.ok;
  } catch (err) {
    console.warn(
      `[GCAL_SHARED_CANCEL_ERROR] eventId=${eventId} cause=${err instanceof Error ? err.message : String(err)}`
    );
    return false;
  }
}

/**
 * SRS FR-11: Tạo & cập nhật sự kiện Google Calendar tách biệt Học viên (120p/15p) vs Giảng viên (10p + Host Key)
 * đồng thời đồng bộ thông tin công việc (KHÔNG kèm Host Key) lên Lịch chung "Freedom – Lịch chung".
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

  // Always sync to "Freedom – Lịch chung" (WITHOUT host_key for security!)
  const sharedRes = await syncWorkEventToSharedCalendar({
    title: `${input.title} — HV: ${input.studentName} | GV: ${input.trainerName}`,
    category: "COACHING_1_1",
    startTimeUtc: input.startTimeUtc,
    endTimeUtc: input.endTimeUtc,
    location: input.zoomUrl,
    descriptionLines: [
      `Học viên: ${input.studentName} (${input.studentEmail})`,
      `Giảng viên phụ trách: ${input.trainerName} (${input.trainerEmail})`,
      `Hạng mục công việc: ${input.taskNames.join(" -> ")}`,
      `Link One Zoom: ${input.zoomUrl} | Passcode: ${input.zoomPasscode}`,
      `Lưu ý: Host Key chỉ hiển thị riêng cho Giảng viên phụ trách tại Cổng Giảng Viên.`,
    ],
    attendeeEmails: [input.trainerEmail, input.studentEmail],
    remindersMinutes: [30, 10],
  });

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
        const [trainerEvt, studentEvt] = await Promise.all([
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

        if (trainerEvt && studentEvt) {
          return {
            studentCalendarEventId: studentEvt.id,
            trainerCalendarEventId: trainerEvt.id,
            sharedCalendarEventId: sharedRes.eventId,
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
    sharedCalendarEventId: sharedRes.eventId,
    mode: sharedRes.synced ? "GOOGLE_API" : "MOCK",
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
