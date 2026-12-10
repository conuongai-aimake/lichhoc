import { loadEnv, type AppEnv } from "@/config/env";
import { getDb } from "./db";
import { acquireDistributedLock, releaseDistributedLock } from "./lock";
import { formatGmt7 } from "./timezone";

export interface ReminderSessionCandidate {
  id: string;
  title: string;
  sequenceOrder: number;
  sessionMode: string;
  attendanceStatus: string;
  startTimeUtc: Date | null;
  endTimeUtc: Date | null;
  studentName: string;
  studentEmail: string;
  studentPhone: string | null;
  programName: string;
  magicToken: string;
  zoomLabel: string | null;
  zoomUrl: string | null;
  zoomPasscode: string | null;
  trainers: Array<{ id: string; fullName: string; email: string }>;
}

export interface OverdueConfirmationCandidate {
  session: ReminderSessionCandidate;
  elapsedHours: number;
  windowKey: string;
}

export interface ReminderChannelsStatus {
  email: { configured: boolean; provider: "RESEND" | "WEBHOOK" | "NONE" };
  telegram: { configured: boolean; provider: "BOT_API" | "WEBHOOK" | "NONE" };
  zaloZns: { configured: boolean; provider: "WEBHOOK" | "NONE" };
  cronSecretConfigured: boolean;
}

export interface ReminderSweepSummary {
  ranAtUtc: string;
  transitionedToPendingConfirmation: number;
  due30mCount: number;
  overdue2hCount: number;
  sentCount: number;
  failedCount: number;
  skippedCount: number;
  channels: ReminderChannelsStatus;
}

const REMINDER_30M_LEAD_MAX_MS = 35 * 60 * 1000; // Quét trước tối đa 35 phút để khớp cron 5-15 phút
const REMINDER_30M_LEAD_MIN_MS = -5 * 60 * 1000; // Dung sai trễ 5 phút nếu cron bị lệch nhẹ
const OVERDUE_STEP_MINUTES = 120; // Nhắc định kỳ mỗi 2 giờ (SRS v1.1 Rule 4A)
const MAX_OVERDUE_BUCKETS = 6; // Tối đa 6 lần nhắc (12 giờ) để tránh spam vô hạn

/**
 * Kiểm tra trạng thái cấu hình các kênh nhắc nhở (không lộ giá trị secret).
 */
export function getReminderChannelsStatus(
  env: AppEnv = loadEnv()
): ReminderChannelsStatus {
  const emailProvider = env.RESEND_API_KEY
    ? "RESEND"
    : env.REMINDER_EMAIL_WEBHOOK_URL
      ? "WEBHOOK"
      : "NONE";

  const telegramProvider =
    env.TELEGRAM_BOT_TOKEN && env.TELEGRAM_CHAT_ID
      ? "BOT_API"
      : env.REMINDER_TELEGRAM_WEBHOOK_URL
        ? "WEBHOOK"
        : "NONE";

  const zaloProvider = env.REMINDER_ZALO_ZNS_WEBHOOK_URL ? "WEBHOOK" : "NONE";

  return {
    email: { configured: emailProvider !== "NONE", provider: emailProvider },
    telegram: { configured: telegramProvider !== "NONE", provider: telegramProvider },
    zaloZns: { configured: zaloProvider !== "NONE", provider: zaloProvider },
    cronSecretConfigured: env.CRON_SECRET.length >= 16,
  };
}

/**
 * Lọc các buổi học sắp diễn ra trong vòng 30 phút tới cần gửi nhắc lịch FR-12.
 */
export function selectSessionsDueFor30mReminder(
  sessions: ReminderSessionCandidate[],
  now: Date
): ReminderSessionCandidate[] {
  const nowMs = now.getTime();
  return sessions.filter((s) => {
    if (s.attendanceStatus !== "PENDING" || !s.startTimeUtc) return false;
    const diffMs = s.startTimeUtc.getTime() - nowMs;
    return diffMs >= REMINDER_30M_LEAD_MIN_MS && diffMs <= REMINDER_30M_LEAD_MAX_MS;
  });
}

/**
 * Lọc các buổi học đã qua giờ kết thúc >= 2 giờ mà vẫn chưa được Giảng viên bấm [Xác nhận Hoàn thành].
 * Mỗi mốc 2 giờ tạo 1 windowKey riêng (`overdue_bucket_1`..`overdue_bucket_6`) để gửi nhắc định kỳ không trùng lặp.
 */
export function selectSessionsOverdueForConfirmation(
  sessions: ReminderSessionCandidate[],
  now: Date
): OverdueConfirmationCandidate[] {
  const nowMs = now.getTime();
  const result: OverdueConfirmationCandidate[] = [];

  for (const session of sessions) {
    if (
      session.attendanceStatus !== "PENDING" &&
      session.attendanceStatus !== "PENDING_CONFIRMATION"
    ) {
      continue;
    }
    if (!session.endTimeUtc) continue;

    const elapsedMinutes = Math.floor((nowMs - session.endTimeUtc.getTime()) / 60000);
    if (elapsedMinutes < OVERDUE_STEP_MINUTES) continue;

    const bucket = Math.floor(elapsedMinutes / OVERDUE_STEP_MINUTES);
    if (bucket > MAX_OVERDUE_BUCKETS) continue;

    result.push({
      session,
      elapsedHours: Math.round((elapsedMinutes / 60) * 10) / 10,
      windowKey: `overdue_bucket_${bucket}`,
    });
  }

  return result;
}

/**
 * Dựng nội dung nhắc lịch trước 30 phút (FR-12).
 * 🔴 Bảo mật: Tuyệt đối KHÔNG đính kèm Host Key phòng Zoom trong nhắc lịch gửi học viên/nhóm chung.
 */
export function build30mReminderContent(
  session: ReminderSessionCandidate,
  appUrl: string
) {
  const startGmt7 = session.startTimeUtc ? formatGmt7(session.startTimeUtc) : "Chưa xác định";
  const endGmt7 = session.endTimeUtc ? formatGmt7(session.endTimeUtc) : "";
  const trainerNames =
    session.trainers.length > 0
      ? session.trainers.map((t) => t.fullName).join(", ")
      : "Đội ngũ Giảng viên";
  const zoomUrl = session.zoomUrl ?? `${appUrl}/book/${session.magicToken}`;
  const passcodeLine = session.zoomPasscode ? `Passcode: ${session.zoomPasscode}` : "";

  const subject = `[Nhắc lịch 30 phút] ${session.title} — ${startGmt7}`;

  const plainText = [
    `⏰ Buổi học của bạn sẽ bắt đầu sau khoảng 30 phút!`,
    ``,
    `• Buổi học: ${session.title} (Buổi #${session.sequenceOrder})`,
    `• Chương trình: ${session.programName}`,
    `• Học viên: ${session.studentName}`,
    `• Giảng viên: ${trainerNames}`,
    `• Thời gian (GMT+7): ${startGmt7}${endGmt7 ? ` → ${endGmt7}` : ""}`,
    session.zoomLabel ? `• Phòng Zoom: ${session.zoomLabel}` : "",
    `• Vào phòng Zoom ngay: ${zoomUrl}`,
    passcodeLine ? `• ${passcodeLine}` : "",
  ]
    .filter(Boolean)
    .join("\n");

  const html = `
    <div style="font-family:sans-serif;max-width:600px;margin:0 auto;padding:24px;border:1px solid #e2e8f0;border-radius:16px;color:#0f172a">
      <div style="display:inline-block;padding:4px 10px;border-radius:999px;background:#eef2ff;color:#4338ca;font-size:12px;font-weight:bold;margin-bottom:12px">
        ⏰ Nhắc lịch trước 30 phút (FR-12)
      </div>
      <h2 style="margin:0 0 12px;color:#1e1b4b">${session.title}</h2>
      <p style="font-size:14px;line-height:1.6;margin:0 0 16px">
        <strong>Chương trình:</strong> ${session.programName}<br/>
        <strong>Học viên:</strong> ${session.studentName}<br/>
        <strong>Giảng viên:</strong> ${trainerNames}<br/>
        <strong>Thời gian (GMT+7):</strong> ${startGmt7}${endGmt7 ? ` → ${endGmt7}` : ""}<br/>
        ${session.zoomLabel ? `<strong>Phòng Zoom:</strong> ${session.zoomLabel}<br/>` : ""}
        ${passcodeLine ? `<strong>${passcodeLine}</strong>` : ""}
      </p>
      <div style="margin:24px 0;text-align:center">
        <a href="${zoomUrl}" style="display:inline-block;background:#4f46e5;color:#ffffff;text-decoration:none;font-weight:bold;padding:12px 24px;border-radius:10px;font-size:14px">
          🎥 Vào phòng Zoom ngay
        </a>
      </div>
    </div>
  `;

  return {
    subject,
    plainText,
    html,
    zoomUrl,
    startGmt7,
    passcode: session.zoomPasscode ?? "",
    trainerNames,
  };
}

/**
 * Dựng nội dung nhắc Giảng viên xác nhận hoàn thành phiên quá hạn >= 2 giờ (SRS v1.1 Rule 4A).
 */
export function buildPendingConfirmationReminderContent(
  session: ReminderSessionCandidate,
  elapsedHours: number,
  appUrl: string
) {
  const endGmt7 = session.endTimeUtc ? formatGmt7(session.endTimeUtc) : "N/A";
  const trainerUrl = `${appUrl}/trainer`;
  const trainerNames =
    session.trainers.length > 0
      ? session.trainers.map((t) => t.fullName).join(", ")
      : "Giảng viên phụ trách";

  const subject = `[Cần xác nhận hoàn thành] ${session.title} (Quá ${elapsedHours}h)`;

  const plainText = [
    `⚠️ Nhắc xác nhận hoàn thành buổi học (SRS v1.1 — không tự động hoàn thành sau 24h)`,
    ``,
    `• Buổi học: ${session.title} — Học viên: ${session.studentName}`,
    `• Giảng viên: ${trainerNames}`,
    `• Giờ kết thúc dự kiến (GMT+7): ${endGmt7} (đã qua ${elapsedHours} giờ)`,
    `• Vui lòng mở Cổng Giảng viên để bấm [Xác nhận Hoàn thành] hoặc [Học viên Vắng mặt] và ghi nhận giờ Overtime thực tế nếu có:`,
    trainerUrl,
  ].join("\n");

  const html = `
    <div style="font-family:sans-serif;max-width:600px;margin:0 auto;padding:24px;border:1px solid #fed7aa;border-radius:16px;color:#0f172a;background:#fffbeb">
      <div style="display:inline-block;padding:4px 10px;border-radius:999px;background:#ffedd5;color:#c2410c;font-size:12px;font-weight:bold;margin-bottom:12px">
        ⚠️ Chờ xác nhận hoàn thành (quá ${elapsedHours} giờ)
      </div>
      <h2 style="margin:0 0 12px;color:#7c2d12">${session.title}</h2>
      <p style="font-size:14px;line-height:1.6;margin:0 0 16px">
        <strong>Học viên:</strong> ${session.studentName}<br/>
        <strong>Giảng viên:</strong> ${trainerNames}<br/>
        <strong>Kết thúc dự kiến (GMT+7):</strong> ${endGmt7}<br/>
        Hệ thống không tự động hoàn thành sau 24h. Vui lòng xác nhận thủ công và ghi nhận thời gian Overtime nếu buổi học kéo dài.
      </p>
      <div style="margin:20px 0;text-align:center">
        <a href="${trainerUrl}" style="display:inline-block;background:#ea580c;color:#ffffff;text-decoration:none;font-weight:bold;padding:12px 24px;border-radius:10px;font-size:14px">
          ✅ Mở Cổng Giảng viên để Xác nhận
        </a>
      </div>
    </div>
  `;

  return { subject, plainText, html, trainerUrl };
}

async function sendEmailChannel(
  env: AppEnv,
  input: {
    to: string;
    subject: string;
    text: string;
    html: string;
    eventType: string;
  }
): Promise<{ status: "SENT" | "FAILED" | "SKIPPED"; error?: string }> {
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
          to: [input.to],
          subject: input.subject,
          html: input.html,
          text: input.text,
        }),
      });
      if (res.ok) return { status: "SENT" };
      const errBody = (await res.text()).slice(0, 160);
      console.warn(`[REMINDER_RESEND_ERROR] HTTP ${res.status}`);
      return { status: "FAILED", error: `Resend HTTP ${res.status}: ${errBody}` };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.warn(`[REMINDER_RESEND_EXCEPTION] ${msg}`);
      return { status: "FAILED", error: msg };
    }
  }

  if (env.REMINDER_EMAIL_WEBHOOK_URL) {
    try {
      const res = await fetch(env.REMINDER_EMAIL_WEBHOOK_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: input.eventType,
          to: input.to,
          subject: input.subject,
          text: input.text,
          html: input.html,
        }),
      });
      if (res.ok) return { status: "SENT" };
      console.warn(`[REMINDER_EMAIL_WEBHOOK_ERROR] HTTP ${res.status}`);
      return { status: "FAILED", error: `Email Webhook HTTP ${res.status}` };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.warn(`[REMINDER_EMAIL_WEBHOOK_EXCEPTION] ${msg}`);
      return { status: "FAILED", error: msg };
    }
  }

  return { status: "SKIPPED", error: "Chưa cấu hình RESEND_API_KEY hoặc REMINDER_EMAIL_WEBHOOK_URL" };
}

async function sendTelegramChannel(
  env: AppEnv,
  input: {
    text: string;
    buttonText: string;
    buttonUrl: string;
    eventType: string;
  }
): Promise<{ status: "SENT" | "FAILED" | "SKIPPED"; error?: string }> {
  if (env.TELEGRAM_BOT_TOKEN && env.TELEGRAM_CHAT_ID) {
    try {
      const res = await fetch(
        `https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/sendMessage`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            chat_id: env.TELEGRAM_CHAT_ID,
            text: input.text,
            disable_web_page_preview: true,
            reply_markup: {
              inline_keyboard: [[{ text: input.buttonText, url: input.buttonUrl }]],
            },
          }),
        }
      );
      if (res.ok) return { status: "SENT" };
      const errBody = (await res.text()).slice(0, 160);
      console.warn(`[REMINDER_TELEGRAM_BOT_ERROR] HTTP ${res.status}`);
      return { status: "FAILED", error: `Telegram API HTTP ${res.status}: ${errBody}` };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.warn(`[REMINDER_TELEGRAM_BOT_EXCEPTION] ${msg}`);
      return { status: "FAILED", error: msg };
    }
  }

  if (env.REMINDER_TELEGRAM_WEBHOOK_URL) {
    try {
      const res = await fetch(env.REMINDER_TELEGRAM_WEBHOOK_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: input.eventType,
          text: input.text,
          buttonText: input.buttonText,
          buttonUrl: input.buttonUrl,
        }),
      });
      if (res.ok) return { status: "SENT" };
      console.warn(`[REMINDER_TELEGRAM_WEBHOOK_ERROR] HTTP ${res.status}`);
      return { status: "FAILED", error: `Telegram Webhook HTTP ${res.status}` };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.warn(`[REMINDER_TELEGRAM_WEBHOOK_EXCEPTION] ${msg}`);
      return { status: "FAILED", error: msg };
    }
  }

  return {
    status: "SKIPPED",
    error: "Chưa cấu hình TELEGRAM_BOT_TOKEN/CHAT_ID hoặc REMINDER_TELEGRAM_WEBHOOK_URL",
  };
}

async function sendZaloZnsChannel(
  env: AppEnv,
  input: {
    phone: string;
    studentName: string;
    title: string;
    startGmt7: string;
    zoomUrl: string;
    passcode: string;
    eventType: string;
  }
): Promise<{ status: "SENT" | "FAILED" | "SKIPPED"; error?: string }> {
  if (!env.REMINDER_ZALO_ZNS_WEBHOOK_URL) {
    return { status: "SKIPPED", error: "Chưa cấu hình REMINDER_ZALO_ZNS_WEBHOOK_URL" };
  }

  try {
    const res = await fetch(env.REMINDER_ZALO_ZNS_WEBHOOK_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        type: input.eventType,
        phone: input.phone,
        studentName: input.studentName,
        sessionTitle: input.title,
        startTimeGmt7: input.startGmt7,
        zoomUrl: input.zoomUrl,
        passcode: input.passcode,
      }),
    });
    if (res.ok) return { status: "SENT" };
    console.warn(`[REMINDER_ZALO_WEBHOOK_ERROR] HTTP ${res.status}`);
    return { status: "FAILED", error: `Zalo ZNS Webhook HTTP ${res.status}` };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.warn(`[REMINDER_ZALO_WEBHOOK_EXCEPTION] ${msg}`);
    return { status: "FAILED", error: msg };
  }
}

async function recordAndDispatchOnce(params: {
  bookedSessionId: string;
  reminderType: "SESSION_30M_BEFORE" | "PENDING_CONFIRMATION_2H";
  channel: "EMAIL" | "TELEGRAM" | "ZALO_ZNS";
  recipient: string;
  windowKey: string;
  payloadSummary: Record<string, string | number>;
  dispatchFn: () => Promise<{ status: "SENT" | "FAILED" | "SKIPPED"; error?: string }>;
}): Promise<"SENT" | "FAILED" | "SKIPPED" | "ALREADY_SENT"> {
  const prisma = getDb();
  const existing = await prisma.reminderLog.findUnique({
    where: {
      bookedSessionId_reminderType_channel_recipient_windowKey: {
        bookedSessionId: params.bookedSessionId,
        reminderType: params.reminderType,
        channel: params.channel,
        recipient: params.recipient,
        windowKey: params.windowKey,
      },
    },
  });

  if (existing && existing.status === "SENT") {
    return "ALREADY_SENT";
  }

  const delivery = await params.dispatchFn();

  if (existing) {
    await prisma.reminderLog.update({
      where: { id: existing.id },
      data: {
        status: delivery.status,
        errorMessage: delivery.error ?? null,
        payloadSummary: params.payloadSummary,
        sentAtUtc: new Date(),
      },
    });
  } else {
    await prisma.reminderLog.create({
      data: {
        bookedSessionId: params.bookedSessionId,
        reminderType: params.reminderType,
        channel: params.channel,
        recipient: params.recipient,
        windowKey: params.windowKey,
        status: delivery.status,
        errorMessage: delivery.error ?? null,
        payloadSummary: params.payloadSummary,
      },
    });
  }

  return delivery.status;
}

/**
 * Quét toàn hệ thống (idempotent, có Distributed Lock):
 * 1. Chuyển các buổi PENDING đã qua giờ kết thúc sang PENDING_CONFIRMATION (SRS v1.1 Rule 4A).
 * 2. Gửi nhắc lịch trước 30 phút qua Email / Telegram / Zalo ZNS kèm nút vào Zoom (FR-12).
 * 3. Gửi nhắc định kỳ mỗi 2 giờ cho Giảng viên nếu còn phiên PENDING_CONFIRMATION chưa bấm Hoàn thành.
 */
export async function runReminderSweep(now: Date = new Date()): Promise<ReminderSweepSummary> {
  const env = loadEnv();
  const channels = getReminderChannelsStatus(env);
  const lock = await acquireDistributedLock("cron:reminders:sweep", 55);

  if (!lock.acquired) {
    return {
      ranAtUtc: now.toISOString(),
      transitionedToPendingConfirmation: 0,
      due30mCount: 0,
      overdue2hCount: 0,
      sentCount: 0,
      failedCount: 0,
      skippedCount: 0,
      channels,
    };
  }

  try {
    const prisma = getDb();

    // 1. Chuyển trạng thái các buổi PENDING đã qua giờ kết thúc dự kiến sang PENDING_CONFIRMATION
    const transitionResult = await prisma.bookedSession.updateMany({
      where: {
        attendanceStatus: "PENDING",
        endTimeUtc: { lt: now },
      },
      data: {
        attendanceStatus: "PENDING_CONFIRMATION",
      },
    });

    // 2. Nạp tập buổi học liên quan (sắp tới trong 40 phút HOẶC đang chờ xác nhận trong 14 giờ gần nhất)
    const lookAhead = new Date(now.getTime() + 40 * 60 * 1000);
    const lookBack = new Date(now.getTime() - 14 * 60 * 60 * 1000);

    const rawSessions = await prisma.bookedSession.findMany({
      where: {
        OR: [
          {
            attendanceStatus: "PENDING",
            startTimeUtc: { gte: new Date(now.getTime() - 10 * 60 * 1000), lte: lookAhead },
          },
          {
            attendanceStatus: "PENDING_CONFIRMATION",
            endTimeUtc: { gte: lookBack, lte: new Date(now.getTime() - 115 * 60 * 1000) },
          },
        ],
      },
      include: {
        zoom: { select: { label: true, meetingUrl: true, passcode: true } },
        enrollment: {
          select: {
            magicToken: true,
            student: { select: { fullName: true, email: true, phoneZalo: true } },
            template: { select: { name: true } },
          },
        },
        assignments: {
          include: {
            staff: { select: { id: true, fullName: true, email: true } },
          },
        },
      },
      take: 200,
    });

    const candidates: ReminderSessionCandidate[] = rawSessions.map((s) => {
      const trainerMap = new Map<string, { id: string; fullName: string; email: string }>();
      for (const a of s.assignments) {
        trainerMap.set(a.staff.id, a.staff);
      }
      return {
        id: s.id,
        title: s.title,
        sequenceOrder: s.sequenceOrder,
        sessionMode: s.sessionMode,
        attendanceStatus: s.attendanceStatus,
        startTimeUtc: s.startTimeUtc,
        endTimeUtc: s.endTimeUtc,
        studentName: s.enrollment.student.fullName,
        studentEmail: s.enrollment.student.email,
        studentPhone: s.enrollment.student.phoneZalo || null,
        programName: s.enrollment.template.name,
        magicToken: s.enrollment.magicToken,
        zoomLabel: s.zoom?.label ?? null,
        zoomUrl: s.zoom?.meetingUrl ?? null,
        zoomPasscode: s.zoom?.passcode ?? null,
        trainers: Array.from(trainerMap.values()),
      };
    });

    const due30m = selectSessionsDueFor30mReminder(candidates, now);
    const overdue2h = selectSessionsOverdueForConfirmation(candidates, now);

    let sentCount = 0;
    let failedCount = 0;
    let skippedCount = 0;

    const tally = (outcome: "SENT" | "FAILED" | "SKIPPED" | "ALREADY_SENT") => {
      if (outcome === "SENT") sentCount++;
      else if (outcome === "FAILED") failedCount++;
      else if (outcome === "SKIPPED") skippedCount++;
    };

    const appUrl = env.NEXT_PUBLIC_APP_URL.replace(/\/$/, "");

    // 3. Gửi nhắc lịch trước 30 phút (FR-12)
    for (const session of due30m) {
      const content = build30mReminderContent(session, appUrl);
      const summary = {
        title: session.title,
        startGmt7: content.startGmt7,
        student: session.studentName,
      };

      // Email cho Học viên
      tally(
        await recordAndDispatchOnce({
          bookedSessionId: session.id,
          reminderType: "SESSION_30M_BEFORE",
          channel: "EMAIL",
          recipient: session.studentEmail,
          windowKey: "30m",
          payloadSummary: summary,
          dispatchFn: () =>
            sendEmailChannel(env, {
              to: session.studentEmail,
              subject: content.subject,
              text: content.plainText,
              html: content.html,
              eventType: "SESSION_30M_BEFORE_STUDENT",
            }),
        })
      );

      // Email cho Giảng viên phụ trách
      for (const trainer of session.trainers) {
        tally(
          await recordAndDispatchOnce({
            bookedSessionId: session.id,
            reminderType: "SESSION_30M_BEFORE",
            channel: "EMAIL",
            recipient: trainer.email,
            windowKey: "30m",
            payloadSummary: summary,
            dispatchFn: () =>
              sendEmailChannel(env, {
                to: trainer.email,
                subject: content.subject,
                text: content.plainText,
                html: content.html,
                eventType: "SESSION_30M_BEFORE_TRAINER",
              }),
          })
        );
      }

      // Zalo ZNS cho Học viên (nếu có SĐT)
      if (session.studentPhone) {
        tally(
          await recordAndDispatchOnce({
            bookedSessionId: session.id,
            reminderType: "SESSION_30M_BEFORE",
            channel: "ZALO_ZNS",
            recipient: session.studentPhone,
            windowKey: "30m",
            payloadSummary: summary,
            dispatchFn: () =>
              sendZaloZnsChannel(env, {
                phone: session.studentPhone!,
                studentName: session.studentName,
                title: session.title,
                startGmt7: content.startGmt7,
                zoomUrl: content.zoomUrl,
                passcode: content.passcode,
                eventType: "SESSION_30M_BEFORE",
              }),
          })
        );
      }

      // Telegram nhóm vận hành kèm nút vào thẳng phòng Zoom
      tally(
        await recordAndDispatchOnce({
          bookedSessionId: session.id,
          reminderType: "SESSION_30M_BEFORE",
          channel: "TELEGRAM",
          recipient: env.TELEGRAM_CHAT_ID || "telegram_webhook",
          windowKey: "30m",
          payloadSummary: summary,
          dispatchFn: () =>
            sendTelegramChannel(env, {
              text: content.plainText,
              buttonText: "🎥 Vào phòng Zoom ngay",
              buttonUrl: content.zoomUrl,
              eventType: "SESSION_30M_BEFORE",
            }),
        })
      );
    }

    // 4. Gửi nhắc xác nhận hoàn thành cho các buổi quá hạn >= 2 giờ (SRS v1.1 Rule 4A)
    for (const item of overdue2h) {
      const content = buildPendingConfirmationReminderContent(
        item.session,
        item.elapsedHours,
        appUrl
      );
      const summary = {
        title: item.session.title,
        student: item.session.studentName,
        elapsedHours: item.elapsedHours,
      };

      for (const trainer of item.session.trainers) {
        tally(
          await recordAndDispatchOnce({
            bookedSessionId: item.session.id,
            reminderType: "PENDING_CONFIRMATION_2H",
            channel: "EMAIL",
            recipient: trainer.email,
            windowKey: item.windowKey,
            payloadSummary: summary,
            dispatchFn: () =>
              sendEmailChannel(env, {
                to: trainer.email,
                subject: content.subject,
                text: content.plainText,
                html: content.html,
                eventType: "PENDING_CONFIRMATION_2H",
              }),
          })
        );
      }

      tally(
        await recordAndDispatchOnce({
          bookedSessionId: item.session.id,
          reminderType: "PENDING_CONFIRMATION_2H",
          channel: "TELEGRAM",
          recipient: env.TELEGRAM_CHAT_ID || "telegram_webhook",
          windowKey: item.windowKey,
          payloadSummary: summary,
          dispatchFn: () =>
            sendTelegramChannel(env, {
              text: content.plainText,
              buttonText: "✅ Xác nhận hoàn thành ngay",
              buttonUrl: content.trainerUrl,
              eventType: "PENDING_CONFIRMATION_2H",
            }),
        })
      );
    }

    return {
      ranAtUtc: now.toISOString(),
      transitionedToPendingConfirmation: transitionResult.count,
      due30mCount: due30m.length,
      overdue2hCount: overdue2h.length,
      sentCount,
      failedCount,
      skippedCount,
      channels,
    };
  } finally {
    await releaseDistributedLock("cron:reminders:sweep", lock.token);
  }
}
