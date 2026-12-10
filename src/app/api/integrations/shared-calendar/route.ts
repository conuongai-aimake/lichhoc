import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import {
  getSharedCalendarStatus,
  pullAndDeduplicateSharedCalendar,
  syncWorkEventToSharedCalendar,
} from "@/lib/google-calendar";
import { apiErrorResponse } from "@/lib/api-error";

/**
 * GET /api/integrations/shared-calendar
 * Kiểm tra trạng thái tích hợp 2 chiều Lịch chung "Freedom – Lịch chung".
 */
export async function GET() {
  return NextResponse.json({
    sharedCalendar: getSharedCalendarStatus(),
  });
}

/**
 * POST /api/integrations/shared-calendar
 * Đồng bộ 2 CHIỀU chuẩn Idempotent giữa Hệ thống ↔ "Freedom – Lịch chung":
 * 1. Dọn sạch các sự kiện trùng lặp (nếu có) trên Lịch chung.
 * 2. Chiều PULL (Lịch chung -> staff_schedule_events): kéo các sự kiện/lịch bận ngoài hệ thống (kể cả cả ngày)
 *    vào "Lịch phân hệ khác" (sourceModule = GOOGLE_CALENDAR, blocksBooking = true) để loại khỏi khung giờ booking;
 *    nếu sự kiện bị xóa trên Google Calendar -> tự động hủy trong DB để mở lại khung giờ.
 * 3. Chiều PUSH (App -> Lịch chung): upsert theo deterministic sourceKey (PUT/POST), không bao giờ nhân bản.
 */
export async function POST() {
  try {
    const now = new Date();
    const errors: string[] = [];

    // 1. PULL & DEDUPLICATE từ "Freedom – Lịch chung"
    const pullRes = await pullAndDeduplicateSharedCalendar();
    if (pullRes.error) errors.push(pullRes.error);

    const activeStaff = await prisma.user.findMany({
      where: {
        status: "ACTIVE",
        OR: [{ role: "STAFF" }, { staffProfile: { isNot: null } }],
      },
      select: { id: true, fullName: true, email: true },
    });

    const activePulledRefIds = new Set<string>();
    let pulledBlockedCount = 0;

    for (const ext of pullRes.externalEvents) {
      const hay = `${ext.summary} ${ext.description} ${ext.creatorEmail ?? ""}`.toLowerCase();
      // Khớp theo email attendee/creator hoặc tên giảng viên; nếu là sự kiện chung team -> áp dụng cho toàn bộ Staff active
      const matchedStaff = activeStaff.filter(
        (st) =>
          ext.attendeeEmails.includes(st.email.toLowerCase()) ||
          hay.includes(st.email.toLowerCase()) ||
          hay.includes(st.fullName.toLowerCase())
      );
      const targetStaff = matchedStaff.length > 0 ? matchedStaff : activeStaff;

      for (const st of targetStaff) {
        const refId = `gcal:${ext.id}:${st.id}`;
        activePulledRefIds.add(refId);

        const existing = await prisma.staffScheduleEvent.findFirst({
          where: { staffId: st.id, externalRefId: refId },
        });

        if (existing) {
          await prisma.staffScheduleEvent.update({
            where: { id: existing.id },
            data: {
              title: ext.summary,
              description: ext.description,
              startTimeUtc: ext.startUtc,
              endTimeUtc: ext.endUtc,
              blocksBooking: true,
              status: "ACTIVE",
            },
          });
        } else {
          await prisma.staffScheduleEvent.create({
            data: {
              staffId: st.id,
              title: ext.summary,
              description: ext.description || "Đồng bộ tự động từ Freedom – Lịch chung",
              sourceModule: "GOOGLE_CALENDAR",
              eventType: "EXTERNAL_BUSY",
              blocksBooking: true,
              countsTowardHealthRule: false,
              startTimeUtc: ext.startUtc,
              endTimeUtc: ext.endUtc,
              externalRefId: refId,
              metadata: { googleEventId: ext.id, isAllDay: ext.isAllDay },
              status: "ACTIVE",
            },
          });
        }
        pulledBlockedCount += 1;
      }
    }

    // Nếu sự kiện GOOGLE_CALENDAR đã bị xóa khỏi Lịch chung -> tự hủy để mở lại khung giờ booking
    if (!pullRes.error) {
      const existingGcalEvents = await prisma.staffScheduleEvent.findMany({
        where: {
          sourceModule: "GOOGLE_CALENDAR",
          status: "ACTIVE",
          endTimeUtc: { gte: now },
        },
        select: { id: true, externalRefId: true },
      });
      for (const row of existingGcalEvents) {
        if (row.externalRefId && !activePulledRefIds.has(row.externalRefId)) {
          await prisma.staffScheduleEvent.update({
            where: { id: row.id },
            data: { status: "CANCELLED" },
          });
        }
      }
    }

    // 2. PUSH IDEMPOTENT (App -> Freedom – Lịch chung)
    const [masterEvents, staffEvents, bookedSessions] = await Promise.all([
      prisma.masterEvent.findMany({
        where: { endTimeUtc: { gte: now } },
        include: { zoom: { select: { meetingUrl: true, passcode: true } } },
        take: 25,
      }),
      prisma.staffScheduleEvent.findMany({
        where: {
          status: "ACTIVE",
          sourceModule: { not: "GOOGLE_CALENDAR" }, // Không đẩy ngược lại sự kiện vừa kéo từ Google Calendar
          endTimeUtc: { gte: now },
        },
        include: { staff: { select: { fullName: true, email: true } } },
        take: 25,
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
        take: 25,
      }),
    ]);

    let syncedLiveCount = 0;
    let queuedPreviewCount = 0;

    for (const ev of masterEvents) {
      const res = await syncWorkEventToSharedCalendar({
        sourceKey: `master:${ev.id}`,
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
        sourceKey: `staffevt:${se.id}`,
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
      else {
        queuedPreviewCount += 1;
        if (res.errorDetail) errors.push(res.errorDetail);
      }
    }

    for (const bs of bookedSessions) {
      if (!bs.startTimeUtc || !bs.endTimeUtc) continue;
      const trainerNames = bs.assignments.map((a) => a.staff.fullName).join(", ") || "Chưa gán";
      const res = await syncWorkEventToSharedCalendar({
        sourceKey: `booked:${bs.id}`,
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
      else {
        queuedPreviewCount += 1;
        if (res.errorDetail) errors.push(res.errorDetail);
      }
    }

    return NextResponse.json({
      sharedCalendar: getSharedCalendarStatus(),
      totalProcessed: masterEvents.length + staffEvents.length + bookedSessions.length,
      syncedLiveCount,
      queuedPreviewCount,
      pulledExternalEventsCount: pullRes.externalEvents.length,
      pulledBlockedSlotsCount: pulledBlockedCount,
      duplicatesRemoved: pullRes.duplicatesRemoved,
      lastError: errors[0] ?? null,
    });
  } catch (error) {
    return apiErrorResponse("SHARED_CALENDAR_SYNC_FAILED", "Không thể đồng bộ 2 chiều Lịch chung", 500, error);
  }
}
