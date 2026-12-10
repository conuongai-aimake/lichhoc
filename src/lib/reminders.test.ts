import { describe, expect, it } from "vitest";
import {
  build30mReminderContent,
  buildPendingConfirmationReminderContent,
  getReminderChannelsStatus,
  selectSessionsDueFor30mReminder,
  selectSessionsOverdueForConfirmation,
  type ReminderSessionCandidate,
} from "./reminders";
import { loadEnv } from "@/config/env";

function makeSession(overrides: Partial<ReminderSessionCandidate> = {}): ReminderSessionCandidate {
  return {
    id: "sess_1",
    title: "Buổi 1: Kickoff & Đánh giá đầu vào",
    sequenceOrder: 1,
    sessionMode: "ONE_ON_ONE",
    attendanceStatus: "PENDING",
    startTimeUtc: new Date("2026-12-10T13:30:00.000Z"),
    endTimeUtc: new Date("2026-12-10T14:30:00.000Z"),
    studentName: "Nguyễn Minh Anh",
    studentEmail: "student@example.com",
    studentPhone: "0901234567",
    programName: "Gói PRO 8 Tuần",
    magicToken: "magic_abc",
    zoomLabel: "One Zoom 100 - Phòng 1",
    zoomUrl: "https://zoom.us/j/8110001111",
    zoomPasscode: "202601",
    trainers: [{ id: "tr_1", fullName: "Mr. Cường", email: "cuong@example.com" }],
    ...overrides,
  };
}

describe("Multi-channel Reminders (FR-12 & SRS v1.1 2h Overdue)", () => {
  it("chọn đúng các buổi sắp diễn ra trong cửa sổ 30 phút tới", () => {
    const now = new Date("2026-12-10T13:00:00.000Z");
    const sessions = [
      makeSession({ id: "due_30m", startTimeUtc: new Date("2026-12-10T13:30:00.000Z") }),
      makeSession({ id: "too_far", startTimeUtc: new Date("2026-12-10T14:00:00.000Z") }),
      makeSession({ id: "already_done", attendanceStatus: "COMPLETED", startTimeUtc: new Date("2026-12-10T13:20:00.000Z") }),
      makeSession({ id: "too_old", startTimeUtc: new Date("2026-12-10T12:40:00.000Z") }),
    ];

    const due = selectSessionsDueFor30mReminder(sessions, now);
    expect(due.map((s) => s.id)).toEqual(["due_30m"]);
  });

  it("chọn đúng các buổi quá hạn >= 2 giờ chưa xác nhận hoàn thành và phân bucket 2h", () => {
    const now = new Date("2026-12-10T18:30:00.000Z");
    const sessions = [
      makeSession({
        id: "just_ended_1h",
        attendanceStatus: "PENDING_CONFIRMATION",
        endTimeUtc: new Date("2026-12-10T17:30:00.000Z"),
      }),
      makeSession({
        id: "overdue_2h",
        attendanceStatus: "PENDING_CONFIRMATION",
        endTimeUtc: new Date("2026-12-10T16:20:00.000Z"),
      }),
      makeSession({
        id: "overdue_4h5",
        attendanceStatus: "PENDING",
        endTimeUtc: new Date("2026-12-10T14:00:00.000Z"),
      }),
      makeSession({
        id: "completed_ok",
        attendanceStatus: "COMPLETED",
        endTimeUtc: new Date("2026-12-10T14:00:00.000Z"),
      }),
      makeSession({
        id: "too_ancient_20h",
        attendanceStatus: "PENDING_CONFIRMATION",
        endTimeUtc: new Date("2026-12-09T22:00:00.000Z"),
      }),
    ];

    const overdue = selectSessionsOverdueForConfirmation(sessions, now);
    expect(overdue.map((o) => ({ id: o.session.id, windowKey: o.windowKey }))).toEqual([
      { id: "overdue_2h", windowKey: "overdue_bucket_1" },
      { id: "overdue_4h5", windowKey: "overdue_bucket_2" },
    ]);
  });

  it("dựng nội dung nhắc lịch 30 phút có link Zoom & Passcode, không bao giờ chứa Host Key", () => {
    const content = build30mReminderContent(makeSession(), "https://lichhoc.conuongai.workers.dev");
    expect(content.subject).toContain("Nhắc lịch 30 phút");
    expect(content.plainText).toContain("https://zoom.us/j/8110001111");
    expect(content.plainText).toContain("Passcode: 202601");
    expect(content.plainText.toLowerCase()).not.toContain("host key");
    expect(content.html).toContain("Vào phòng Zoom ngay");
  });

  it("dựng nội dung nhắc xác nhận hoàn thành quá 2 giờ kèm link tới Cổng Giảng viên", () => {
    const content = buildPendingConfirmationReminderContent(
      makeSession(),
      2.5,
      "https://lichhoc.conuongai.workers.dev"
    );
    expect(content.subject).toContain("Quá 2.5h");
    expect(content.trainerUrl).toBe("https://lichhoc.conuongai.workers.dev/trainer");
    expect(content.plainText).toContain("không tự động hoàn thành sau 24h");
  });

  it("báo cáo đúng trạng thái cấu hình các kênh nhắc nhở mà không lộ secret", () => {
    const env = loadEnv({
      NODE_ENV: "test",
      RESEND_API_KEY: "re_test_key",
      TELEGRAM_BOT_TOKEN: "123456:ABCDEF",
      TELEGRAM_CHAT_ID: "-1001234567",
      CRON_SECRET: "super-secret-cron-token-123456",
    });
    const status = getReminderChannelsStatus(env);
    expect(status).toEqual({
      email: { configured: true, provider: "RESEND" },
      telegram: { configured: true, provider: "BOT_API" },
      zaloZns: { configured: false, provider: "NONE" },
      cronSecretConfigured: true,
    });
  });
});
