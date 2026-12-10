import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import {
  getSharedCalendarStatus,
  syncWorkEventToSharedCalendar,
} from "@/lib/google-calendar";
import { apiErrorResponse } from "@/lib/api-error";

/**
 * GET /api/integrations/shared-calendar
 * Kiểm tra trạng thái tích hợp Lịch chung "Freedom – Lịch chung".
 */
export async function GET() {
  return NextResponse.json({
    sharedCalendar: getSharedCalendarStatus(),
  });
}

/**
 * POST /api/integrations/shared-calendar
 * Đồng bộ hàng loạt toàn bộ công việc / sự kiện sắp tới lên Lịch chung "Freedom – Lịch chung" (tối đa 50 sự kiện/lần).
 */
export async function POST() {
  try {
    const now = new Date();
    const [masterEvents, staffEvents, bookedSessions] = await Promise.all([
      prisma.masterEvent.findMany({
        where: { endTimeUtc: { gte: now } },
        include: { zoom: { select: { meetingUrl: true, passcode: true } } },
        take: 20,
      }),
      prisma.staffScheduleEvent.findMany({
        where: { status: "ACTIVE", endTimeUtc: { gte: now } },
        include: { staff: { select: { fullName: true, email: true } } },
        take: 20,
      }),
      prisma.bookedSession.findMany({
        where: {
          attendanceStatus: { in: ["PENDING", "PENDING_CONFIRMATION"] },
          startTimeUtc: { not: null },
          endTimeUtc: { gte: now },
        },
        include: {
          zoom: { select: { meetingUrl: true, passcode: true } },
          enrollment: { include: { student: { select: { fullName: true, email: true } } } },
          assignments: { include: { staff: { select: { fullName: true, email: true } } } },
        },
        take: 20,
      }),
    ]);

    let syncedLiveCount = 0;
    let queuedPreviewCount = 0;
    const errors: string[] = [];

    for (const ev of masterEvents) {
      const res = await syncWorkEventToSharedCalendar({
        title: ev.title,
        category: ev.eventType === "COHORT_EVENT" ? "COHORT_EVENT" : "GROUP_COACHING",
        startTimeUtc: ev.startTimeUtc,
        endTimeUtc: ev.endTimeUtc,
        location: ev.zoom?.meetingUrl,
        descriptionLines: [
          `Loại sự kiện: ${ev.eventType}`,
          `Link One Zoom: ${ev.zoom?.meetingUrl ?? "Chưa gán"} | Passcode: ${ev.zoom?.passcode ?? "—"}`,
        ],
      });
      if (res.synced) syncedLiveCount += 1;
      else {
        queuedPreviewCount += 1;
        if (res.errorDetail) errors.push(res.errorDetail);
      }
    }

    for (const se of staffEvents) {
      const res = await syncWorkEventToSharedCalendar({
        title: `${se.title} — ${se.staff.fullName}`,
        category: "STAFF_WORK",
        startTimeUtc: se.startTimeUtc,
        endTimeUtc: se.endTimeUtc,
        attendeeEmails: [se.staff.email],
        descriptionLines: [
          `Phân hệ nguồn: ${se.sourceModule}`,
          `Nhân sự: ${se.staff.fullName} (${se.staff.email})`,
          se.description || "Công việc đồng bộ từ hệ thống điều phối",
        ],
      });
      if (res.synced) syncedLiveCount += 1;
      else queuedPreviewCount += 1;
    }

    for (const bs of bookedSessions) {
      if (!bs.startTimeUtc || !bs.endTimeUtc) continue;
      const trainerNames = bs.assignments.map((a) => a.staff.fullName).join(", ") || "Chưa gán";
      const res = await syncWorkEventToSharedCalendar({
        title: `${bs.title} — HV: ${bs.enrollment.student.fullName} | GV: ${trainerNames}`,
        category: bs.sessionMode === "ONE_ON_ONE" ? "COACHING_1_1" : "GROUP_COACHING",
        startTimeUtc: bs.startTimeUtc,
        endTimeUtc: bs.endTimeUtc,
        location: bs.zoom?.meetingUrl,
        attendeeEmails: [
          bs.enrollment.student.email,
          ...bs.assignments.map((a) => a.staff.email),
        ],
        descriptionLines: [
          `Học viên: ${bs.enrollment.student.fullName}`,
          `Giảng viên: ${trainerNames}`,
          `Link Zoom: ${bs.zoom?.meetingUrl ?? "—"} | Passcode: ${bs.zoom?.passcode ?? "—"}`,
        ],
      });
      if (res.synced) syncedLiveCount += 1;
      else queuedPreviewCount += 1;
    }

    return NextResponse.json({
      sharedCalendar: getSharedCalendarStatus(),
      totalProcessed: masterEvents.length + staffEvents.length + bookedSessions.length,
      syncedLiveCount,
      queuedPreviewCount,
      lastError: errors[0] ?? null,
    });
  } catch (error) {
    return apiErrorResponse("SHARED_CALENDAR_SYNC_FAILED", "Không thể đồng bộ lên Lịch chung", 500, error);
  }
}
