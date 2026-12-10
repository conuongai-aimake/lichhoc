import { describe, expect, it } from "vitest";
import {
  getSharedCalendarStatus,
  syncWorkEventToSharedCalendar,
  syncSessionToGoogleCalendar,
} from "./google-calendar";
import { encryptSecret } from "./crypto";

describe("Google Shared Calendar (Freedom – Lịch chung) Integration", () => {
  it("targets the exact Freedom – Lịch chung Calendar ID by default", () => {
    const status = getSharedCalendarStatus();
    expect(status.calendarId).toBe(
      "e3eea5b05b7f30b651f49c0c267326835bb5cec841429d24bfd1b4562483d882@group.calendar.google.com"
    );
    expect(status.calendarName).toBe("Freedom – Lịch chung");
  });

  it("formats staff work events with 30m and 10m popup reminders", async () => {
    const res = await syncWorkEventToSharedCalendar({
      title: "Họp giao ban Vận hành",
      category: "STAFF_WORK",
      startTimeUtc: new Date("2026-12-15T02:00:00Z"),
      endTimeUtc: new Date("2026-12-15T03:30:00Z"),
      descriptionLines: ["Phân hệ: OPERATIONS", "Nhân sự: Lê Hoàng An"],
    });

    expect(res.calendarId).toBe(
      "e3eea5b05b7f30b651f49c0c267326835bb5cec841429d24bfd1b4562483d882@group.calendar.google.com"
    );
    expect(res.payloadPreview.summary).toContain("[Công việc Staff]");
    expect(res.payloadPreview.remindersMinutes).toEqual([30, 10]);
  });

  it("sets immediate [0, 5] reminders for Overtime Overlap Alert notifications", async () => {
    const res = await syncWorkEventToSharedCalendar({
      title: "Ca 1:1 kéo dài +30p đè ca kế tiếp",
      category: "OVERTIME_ALERT",
      startTimeUtc: new Date("2026-12-15T14:00:00Z"),
      endTimeUtc: new Date("2026-12-15T14:30:00Z"),
      descriptionLines: ["Cần Admin điều phối hỗ trợ ca sau"],
    });

    expect(res.payloadPreview.summary).toContain("[CẢNH BÁO OVERTIME / ĐÈ CA]");
    expect(res.payloadPreview.remindersMinutes).toEqual([0, 5]);
  });

  it("keeps decrypted Zoom host_key strictly in trainer event and NEVER leaks it to student event", async () => {
    const res = await syncSessionToGoogleCalendar({
      sessionId: "sess_1",
      title: "Buổi 1: Kickoff",
      startTimeUtc: new Date("2026-12-15T02:00:00Z"),
      endTimeUtc: new Date("2026-12-15T03:00:00Z"),
      studentEmail: "hocvien@gmail.com",
      studentName: "Nguyễn A",
      studentTimezone: "Asia/Ho_Chi_Minh",
      trainerEmail: "mentor@coaching.vn",
      trainerName: "Coach An",
      taskNames: ["Đánh giá đầu vào"],
      zoomUrl: "https://zoom.us/j/123",
      zoomPasscode: "202601",
      zoomHostKeyEncrypted: encryptSecret("482910"),
    });

    expect(res.sharedCalendarEventId).toBeTruthy();
    expect(res.trainerEventPreview.description).toContain("482910");
    expect(res.studentEventPreview.description).not.toContain("482910");
  });
});
