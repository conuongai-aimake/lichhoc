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
  /** Khóa duy nhất (vd: "booked:abc", "master:xyz") để upsert idempotent, không bao giờ nhân bản sự kiện */
  sourceKey?: string;
  title: string;
  category: "COACHING_1_1" | "GROUP_COACHING" | "COHORT_EVENT" | "STAFF_WORK" | "OVERTIME_ALERT";
  startTimeUtc: Date;
  endTimeUtc: Date;
  descriptionLines: string[];
  attendeeEmails?: string[];
  remindersMinutes?: number[];
  location?: string;
}

export interface PulledGoogleCalendarEvent {
  id: string;
  summary: string;
  description: string;
  startUtc: Date;
  endUtc: Date;
  isAllDay: boolean;
  creatorEmail?: string;
  attendeeEmails: string[];
  isAppManaged: boolean;
}

export interface SharedCalendarSyncResponse {
  synced: boolean;
  mode: "SERVICE_ACCOUNT" | "OAUTH_REFRESH_TOKEN" | "MOCK_PENDING_CREDENTIALS";
  calendarId: string;
  calendarName: string;
  eventId: string;
  htmlLink?: string;
  errorDetail?: string;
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
    .replace(/\\n/g, "\n")
    .replace(/-----BEGIN PRIVATE KEY-----/g, "")
    .replace(/-----END PRIVATE KEY-----/g, "")
    .replace(/\s+/g, "");
  const buf = Buffer.from(clean, "base64");
  return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
}

/**
 * Ký JWT RS256 bằng globalThis.crypto.subtle (WebCrypto chuẩn trên cả Cloudflare Workers `workerd` lẫn Node.js 20+)
 * để lấy Access Token cho Google Service Account ghi vào Lịch chung "Freedom – Lịch chung".
 */
async function getServiceAccountAccessToken(
  serviceAccountJson: string
): Promise<{ token: string | null; error?: string }> {
  try {
    const trimmed = serviceAccountJson.trim().replace(/^\uFEFF/, "");
    const sa = JSON.parse(trimmed) as {
      client_email?: string;
      private_key?: string;
      private_key_id?: string;
      token_uri?: string;
    };
    if (!sa.client_email || !sa.private_key) {
      return { token: null, error: "JSON thiếu client_email hoặc private_key" };
    }

    const subtle = globalThis.crypto?.subtle ?? crypto.webcrypto?.subtle;
    if (!subtle) {
      return { token: null, error: "WebCrypto subtle không khả dụng trên runtime" };
    }

    const now = Math.floor(Date.now() / 1000);
    const header = base64UrlEncode(
      JSON.stringify({
        alg: "RS256",
        typ: "JWT",
        ...(sa.private_key_id ? { kid: sa.private_key_id } : {}),
      })
    );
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

    const key = await subtle.importKey(
      "pkcs8",
      pemToArrayBuffer(sa.private_key),
      { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
      false,
      ["sign"]
    );
    const signature = await subtle.sign(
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
    if (!res.ok) {
      const errText = await res.text();
      const kidHint = sa.private_key_id ? ` [kid=${sa.private_key_id.slice(0, 8)}]` : "";
      return { token: null, error: `Google OAuth token HTTP ${res.status}${kidHint}: ${errText.slice(0, 160)}` };
    }
    const data = (await res.json()) as { access_token?: string };
    return data.access_token
      ? { token: data.access_token }
      : { token: null, error: "Google OAuth không trả về access_token" };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.warn(`[GCAL_SA_TOKEN_ERROR] Không lấy được Service Account token: ${msg}`);
    return { token: null, error: `Parse/Sign SA JSON lỗi: ${msg}` };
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

function buildDeterministicEventId(sourceKey: string): string {
  // Google Calendar API v3 event id chỉ cho phép ký tự base32hex (a-v, 0-9), dài 5..1024 ký tự
  const hashHex = crypto.createHash("sha256").update(sourceKey).digest("hex").slice(0, 32);
  return `lh${hashHex}`;
}

async function resolveSharedCalendarAccessToken(): Promise<{
  token: string | null;
  mode: SharedCalendarSyncResponse["mode"];
  error?: string;
}> {
  const env = loadEnv();
  const status = getSharedCalendarStatus();
  if (status.mode === "OAUTH_REFRESH_TOKEN" && env.GOOGLE_SHARED_CALENDAR_REFRESH_TOKEN) {
    const token = await refreshGoogleAccessToken(env.GOOGLE_SHARED_CALENDAR_REFRESH_TOKEN);
    return token
      ? { token, mode: "OAUTH_REFRESH_TOKEN" }
      : { token: null, mode: "OAUTH_REFRESH_TOKEN", error: "Không thể làm mới OAuth access_token" };
  }
  if (status.mode === "SERVICE_ACCOUNT" && env.GOOGLE_SERVICE_ACCOUNT_JSON) {
    const res = await getServiceAccountAccessToken(env.GOOGLE_SERVICE_ACCOUNT_JSON);
    return { token: res.token, mode: "SERVICE_ACCOUNT", error: res.error };
  }
  return { token: null, mode: "MOCK_PENDING_CREDENTIALS" };
}

async function createGoogleCalendarEvent(params: {
  accessToken: string;
  calendarId?: string;
  deterministicId?: string;
  sourceKey?: string;
  summary: string;
  description: string;
  location?: string;
  startTimeUtc: Date;
  endTimeUtc: Date;
  attendees: Array<{ email: string }>;
  remindersMinutes: number[];
  isServiceAccount?: boolean;
}): Promise<{ id: string; htmlLink?: string; error?: string }> {
  const targetCal = encodeURIComponent(params.calendarId ?? "primary");
  const includeAttendees = !params.isServiceAccount && params.attendees.length > 0;
  const query = includeAttendees ? "?sendUpdates=all" : "";

  const eventBody = {
    ...(params.deterministicId ? { id: params.deterministicId } : {}),
    summary: params.summary,
    description: params.description,
    ...(params.location ? { location: params.location } : {}),
    start: { dateTime: params.startTimeUtc.toISOString(), timeZone: "UTC" },
    end: { dateTime: params.endTimeUtc.toISOString(), timeZone: "UTC" },
    ...(includeAttendees ? { attendees: params.attendees } : {}),
    ...(params.sourceKey
      ? { extendedProperties: { private: { lichhocSourceKey: params.sourceKey } } }
      : {}),
    reminders: {
      useDefault: false,
      overrides: params.remindersMinutes.map((minutes) => ({
        method: "popup",
        minutes,
      })),
    },
  };

  // Idempotent Upsert: nếu có deterministicId, thử PUT cập nhật sự kiện sẵn có trước; nếu chưa tồn tại (404) mới POST tạo mới!
  if (params.deterministicId) {
    const putRes = await fetch(
      `https://www.googleapis.com/calendar/v3/calendars/${targetCal}/events/${encodeURIComponent(params.deterministicId)}${query}`,
      {
        method: "PUT",
        headers: {
          Authorization: `Bearer ${params.accessToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(eventBody),
      }
    );
    if (putRes.ok) {
      const updated = (await putRes.json()) as { id?: string; htmlLink?: string };
      if (updated.id) return { id: updated.id, htmlLink: updated.htmlLink };
    }
    // 404 = chưa tồn tại -> tiếp tục POST tạo mới với chính deterministicId này
  }

  const res = await fetch(
    `https://www.googleapis.com/calendar/v3/calendars/${targetCal}/events${query}`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${params.accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(eventBody),
    }
  );

  if (!res.ok) {
    const errText = await res.text();
    return { id: "", error: `Google Calendar API HTTP ${res.status}: ${errText.slice(0, 180)}` };
  }
  const created = (await res.json()) as { id?: string; htmlLink?: string };
  return created.id
    ? { id: created.id, htmlLink: created.htmlLink }
    : { id: "", error: "Google Calendar API không trả về event id" };
}

/**
 * Kiểm tra trạng thái kết nối tới Lịch chung "Freedom – Lịch chung".
 * Ưu tiên OAUTH_REFRESH_TOKEN khi có đủ (vì OAuth của Gmail thật cho phép mời attendees hiện thẳng lên lịch cá nhân của Học viên & Giảng viên);
 * fallback sang SERVICE_ACCOUNT (chỉ ghi được lên Lịch chung, không gửi invite attendees do giới hạn Google Workspace).
 */
export function getSharedCalendarStatus() {
  const env = loadEnv();
  const cid = Buffer.from(env.GOOGLE_SHARED_CALENDAR_ID, "utf8").toString("base64");
  const mode: SharedCalendarSyncResponse["mode"] =
    env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET && env.GOOGLE_SHARED_CALENDAR_REFRESH_TOKEN
      ? "OAUTH_REFRESH_TOKEN"
      : env.GOOGLE_SERVICE_ACCOUNT_JSON
      ? "SERVICE_ACCOUNT"
      : "MOCK_PENDING_CREDENTIALS";

  return {
    calendarId: env.GOOGLE_SHARED_CALENDAR_ID,
    calendarName: env.GOOGLE_SHARED_CALENDAR_NAME,
    mode,
    isLiveConfigured: mode !== "MOCK_PENDING_CREDENTIALS",
    canInvitePersonalCalendars: mode === "OAUTH_REFRESH_TOKEN",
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

  const auth = await resolveSharedCalendarAccessToken();
  const accessToken = auth.token;
  let errorDetail: string | undefined = auth.error;
  const deterministicId = input.sourceKey ? buildDeterministicEventId(input.sourceKey) : undefined;

  if (accessToken) {
    try {
      const created = await createGoogleCalendarEvent({
        accessToken,
        calendarId: status.calendarId,
        deterministicId,
        sourceKey: input.sourceKey,
        summary,
        description,
        location: input.location,
        startTimeUtc: input.startTimeUtc,
        endTimeUtc: input.endTimeUtc,
        attendees: (input.attendeeEmails ?? []).map((email) => ({ email })),
        remindersMinutes,
        isServiceAccount: auth.mode === "SERVICE_ACCOUNT",
      });
      if (created.id) {
        return {
          synced: true,
          mode: auth.mode,
          calendarId: status.calendarId,
          calendarName: status.calendarName,
          eventId: created.id,
          htmlLink: created.htmlLink,
          payloadPreview: { summary, description, remindersMinutes },
        };
      }
      errorDetail = created.error;
    } catch (err) {
      errorDetail = err instanceof Error ? err.message : String(err);
      console.warn(
        `[GCAL_SHARED_SYNC_ERROR] calendar=${status.calendarId} cause=${errorDetail}`
      );
    }
  }

  return {
    synced: false,
    mode: auth.mode,
    calendarId: status.calendarId,
    calendarName: status.calendarName,
    eventId: deterministicId ?? `gcal_shared_${crypto.randomBytes(6).toString("hex")}`,
    errorDetail,
    payloadPreview: { summary, description, remindersMinutes },
  };
}

const APP_EVENT_PREFIXES = [
  "[1:1 Coaching]",
  "[Group Coaching]",
  "[Sự kiện Cohort]",
  "[Công việc Staff]",
  "[CẢNH BÁO OVERTIME / ĐÈ CA]",
];

/**
 * Chiều 2 (Pull): Đọc toàn bộ sự kiện sắp tới từ "Freedom – Lịch chung" (cả sự kiện theo giờ lẫn cả ngày)
 * để nhập các lịch bận ngoài hệ thống vào `staff_schedule_events` và tự động dọn các bản sao trùng lặp.
 */
export async function pullAndDeduplicateSharedCalendar(): Promise<{
  externalEvents: PulledGoogleCalendarEvent[];
  duplicatesRemoved: number;
  error?: string;
}> {
  const status = getSharedCalendarStatus();
  const auth = await resolveSharedCalendarAccessToken();
  if (!auth.token) {
    return { externalEvents: [], duplicatesRemoved: 0, error: auth.error };
  }

  try {
    const timeMin = new Date(Date.now() - 24 * 3_600_000).toISOString();
    const timeMax = new Date(Date.now() + 90 * 86_400_000).toISOString();
    const cal = encodeURIComponent(status.calendarId);
    const url = `https://www.googleapis.com/calendar/v3/calendars/${cal}/events?singleEvents=true&orderBy=startTime&timeMin=${encodeURIComponent(timeMin)}&timeMax=${encodeURIComponent(timeMax)}&maxResults=250`;

    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${auth.token}` },
    });
    if (!res.ok) {
      const errText = await res.text();
      return {
        externalEvents: [],
        duplicatesRemoved: 0,
        error: `Không đọc được Lịch chung HTTP ${res.status}: ${errText.slice(0, 160)}`,
      };
    }

    const data = (await res.json()) as {
      items?: Array<{
        id?: string;
        status?: string;
        summary?: string;
        description?: string;
        start?: { dateTime?: string; date?: string };
        end?: { dateTime?: string; date?: string };
        creator?: { email?: string };
        attendees?: Array<{ email?: string }>;
        extendedProperties?: { private?: { lichhocSourceKey?: string } };
      }>;
    };

    const items = (data.items ?? []).filter((it) => it.status !== "cancelled" && it.id);
    const seenAppEventKeys = new Map<string, string>();
    const duplicateIdsToDelete: string[] = [];
    const externalEvents: PulledGoogleCalendarEvent[] = [];

    for (const item of items) {
      const summary = item.summary ?? "(Không tiêu đề)";
      const isAllDay = Boolean(item.start?.date && !item.start?.dateTime);
      const startUtc = item.start?.dateTime
        ? new Date(item.start.dateTime)
        : item.start?.date
        ? new Date(`${item.start.date}T00:00:00+07:00`)
        : null;
      const endUtc = item.end?.dateTime
        ? new Date(item.end.dateTime)
        : item.end?.date
        ? new Date(`${item.end.date}T00:00:00+07:00`)
        : null;

      if (!startUtc || !endUtc || Number.isNaN(startUtc.getTime())) continue;

      const isAppManaged =
        Boolean(item.extendedProperties?.private?.lichhocSourceKey) ||
        APP_EVENT_PREFIXES.some((p) => summary.startsWith(p));

      if (isAppManaged) {
        const dedupKey = `${summary}|${startUtc.toISOString()}|${endUtc.toISOString()}`;
        const existingId = seenAppEventKeys.get(dedupKey);
        if (existingId) {
          // Ưu tiên giữ lại bản có ID chuẩn deterministic `lh...`
          if (item.id!.startsWith("lh") && !existingId.startsWith("lh")) {
            duplicateIdsToDelete.push(existingId);
            seenAppEventKeys.set(dedupKey, item.id!);
          } else {
            duplicateIdsToDelete.push(item.id!);
          }
        } else {
          seenAppEventKeys.set(dedupKey, item.id!);
        }
        continue;
      }

      externalEvents.push({
        id: item.id!,
        summary,
        description: item.description ?? "",
        startUtc,
        endUtc,
        isAllDay,
        creatorEmail: item.creator?.email,
        attendeeEmails: (item.attendees ?? [])
          .map((a) => a.email?.toLowerCase())
          .filter((e): e is string => Boolean(e)),
        isAppManaged: false,
      });
    }

    // Dọn sạch các sự kiện bị nhân bản trước đó trên Lịch chung
    let duplicatesRemoved = 0;
    for (const dupId of duplicateIdsToDelete) {
      const delRes = await fetch(
        `https://www.googleapis.com/calendar/v3/calendars/${cal}/events/${encodeURIComponent(dupId)}`,
        {
          method: "DELETE",
          headers: { Authorization: `Bearer ${auth.token}` },
        }
      );
      if (delRes.ok) duplicatesRemoved += 1;
    }

    return { externalEvents, duplicatesRemoved };
  } catch (err) {
    return {
      externalEvents: [],
      duplicatesRemoved: 0,
      error: err instanceof Error ? err.message : String(err),
    };
  }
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
    const tokenRes = await getServiceAccountAccessToken(env.GOOGLE_SERVICE_ACCOUNT_JSON);
    accessToken = tokenRes.token;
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

  // Always sync to "Freedom – Lịch chung" with deterministic sourceKey (WITHOUT host_key for security!)
  const sharedRes = await syncWorkEventToSharedCalendar({
    sourceKey: `booked:${input.sessionId}`,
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

        if (trainerEvt.id && studentEvt.id) {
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
