import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { validateUpfrontBatchBooking } from "@/engine";
import { acquireDistributedLock, releaseDistributedLock } from "@/lib/lock";
import { syncSessionToGoogleCalendar } from "@/lib/google-calendar";

const confirmBatchSchema = z.object({
  enrollmentId: z.string().min(1),
  selections: z
    .array(
      z.object({
        sequenceOrder: z.number().int().min(1),
        startUtc: z.string().datetime(),
        endUtc: z.string().datetime(),
        masterEventId: z.string().nullable().optional(),
        zoomId: z.string().nullable().optional(),
        assignments: z
          .array(
            z.object({
              taskId: z.string().min(1),
              staffId: z.string().min(1),
              startUtc: z.string().datetime(),
              endUtc: z.string().datetime(),
            })
          )
          .default([]),
      })
    )
    .min(1),
});

/**
 * SRS FR-07 + NFR Concurrency Control:
 * - Xác thực đặt trọn gói đủ N buổi (Buổi 1..N, khoảng cách tối thiểu, max_sessions_per_week, <= End_Date).
 * - Khóa phân tán Redis (Distributed Lock) + PostgreSQL Transaction SERIALIZABLE chống double-booking.
 * - Đồng bộ sự kiện Google Calendar tách biệt cho Học viên & Giảng viên (FR-11).
 */
export async function POST(req: Request) {
  const lockKey = "batch-booking-global-commit";
  let lockToken = "";

  try {
    const body = await req.json();
    const parsed = confirmBatchSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Dữ liệu xác nhận đặt lịch không hợp lệ", issues: parsed.error.issues },
        { status: 400 }
      );
    }

    const { enrollmentId, selections } = parsed.data;
    const enrollment = await prisma.enrollment.findUnique({
      where: { id: enrollmentId },
      include: {
        student: true,
        template: { include: { templateSessions: true } },
        bookedSessions: { orderBy: { sequenceOrder: "asc" } },
      },
    });

    if (!enrollment) {
      return NextResponse.json({ error: "Không tìm thấy hồ sơ ghi danh" }, { status: 404 });
    }

    if (enrollment.student.bookingLocked) {
      return NextResponse.json(
        { error: "Tài khoản học viên hiện đang bị khóa quyền đặt lịch. Vui lòng liên hệ CSKH." },
        { status: 403 }
      );
    }

    // 1. Validate upfront batch booking rules
    const validation = validateUpfrontBatchBooking(
      selections.map((s) => ({
        sequenceOrder: s.sequenceOrder,
        startUtc: new Date(s.startUtc),
        endUtc: new Date(s.endUtc),
      })),
      {
        expectedTotalSessions: enrollment.template.templateSessions.length,
        startDateUtc: enrollment.startDate,
        endDateUtc: enrollment.endDate,
        maxSessionsPerWeek: enrollment.template.maxSessionsPerWeek,
        minHoursBetweenSessions: enrollment.template.minHoursBetweenSessions,
      }
    );

    if (!validation.valid) {
      return NextResponse.json(
        { error: "Lịch chọn chưa thỏa mãn ràng buộc gói", errors: validation.errors },
        { status: 400 }
      );
    }

    // 2. Acquire Distributed Lock before Serializable Transaction
    const lock = await acquireDistributedLock(lockKey, 20);
    if (!lock.acquired) {
      return NextResponse.json(
        { error: "Hệ thống đang xử lý lượt chốt lịch khác. Vui lòng thử lại sau vài giây." },
        { status: 409 }
      );
    }
    lockToken = lock.token;

    // 3. Conflict validation (read-only) + Cloudflare D1 Atomic Batch Transaction (không dùng interactive transaction)
    for (const sel of selections) {
      const startUtc = new Date(sel.startUtc);
      const endUtc = new Date(sel.endUtc);

      for (const assign of sel.assignments) {
        const conflict = await prisma.sessionTaskAssignment.findFirst({
          where: {
            staffId: assign.staffId,
            startTimeUtc: { lt: new Date(assign.endUtc) },
            endTimeUtc: { gt: new Date(assign.startUtc) },
            bookedSession: { attendanceStatus: { not: "RESCHEDULED" } },
          },
        });
        if (conflict) {
          throw new Error(
            `Xung đột lịch nhân sự tại Buổi ${sel.sequenceOrder}. Vui lòng chọn khung giờ khác.`
          );
        }

        const crossModuleConflict = await prisma.staffScheduleEvent.findFirst({
          where: {
            staffId: assign.staffId,
            status: "ACTIVE",
            blocksBooking: true,
            startTimeUtc: { lt: new Date(assign.endUtc) },
            endTimeUtc: { gt: new Date(assign.startUtc) },
          },
        });
        if (crossModuleConflict) {
          throw new Error(
            `Nhân sự đã có lịch "${crossModuleConflict.title}" (${crossModuleConflict.sourceModule}) tại Buổi ${sel.sequenceOrder}.`
          );
        }
      }

      if (sel.zoomId && !sel.masterEventId) {
        const padStart = new Date(startUtc.getTime() - 10 * 60_000);
        const padEnd = new Date(endUtc.getTime() + 10 * 60_000);
        const zoomConflict = await prisma.bookedSession.findFirst({
          where: {
            zoomId: sel.zoomId,
            enrollmentId: { not: enrollmentId },
            attendanceStatus: { not: "RESCHEDULED" },
            startTimeUtc: { lt: padEnd },
            endTimeUtc: { gt: padStart },
          },
        });
        if (zoomConflict) {
          throw new Error(
            `Phòng One Zoom cho Buổi ${sel.sequenceOrder} vừa được đặt bởi học viên khác.`
          );
        }
      }
    }

    // Build flat operations for D1 atomic batch transaction (prisma.$transaction([...]))
    const batchOps = [];
    const updatedSessionIds: string[] = [];

    for (const sel of selections) {
      const targetSession = enrollment.bookedSessions.find(
        (bs) => bs.sequenceOrder === sel.sequenceOrder
      );
      if (!targetSession) continue;

      const startUtc = new Date(sel.startUtc);
      const endUtc = new Date(sel.endUtc);
      const plannedDurationMinutes = Math.max(
        0,
        Math.round((endUtc.getTime() - startUtc.getTime()) / 60_000)
      );

      updatedSessionIds.push(targetSession.id);

      batchOps.push(
        prisma.sessionTaskAssignment.deleteMany({
          where: { bookedSessionId: targetSession.id },
        })
      );

      batchOps.push(
        prisma.bookedSession.update({
          where: { id: targetSession.id },
          data: {
            startTimeUtc: startUtc,
            endTimeUtc: endUtc,
            plannedDurationMinutes,
            zoomId: sel.zoomId ?? null,
            masterEventId: sel.masterEventId ?? null,
          },
        })
      );

      for (const a of sel.assignments) {
        batchOps.push(
          prisma.sessionTaskAssignment.create({
            data: {
              bookedSessionId: targetSession.id,
              taskId: a.taskId,
              staffId: a.staffId,
              startTimeUtc: new Date(a.startUtc),
              endTimeUtc: new Date(a.endUtc),
            },
          })
        );

        batchOps.push(
          prisma.rescheduleLog.updateMany({
            where: {
              freedStaffId: a.staffId,
              reallocatedStatus: "OPEN",
              freedStartUtc: { lte: new Date(a.startUtc) },
              freedEndUtc: { gte: new Date(a.endUtc) },
            },
            data: { reallocatedStatus: "REALLOCATED" },
          })
        );
      }
    }

    batchOps.push(
      prisma.enrollment.update({
        where: { id: enrollmentId },
        data: { isInitialBooked: true, status: "ACTIVE" },
      })
    );

    await prisma.$transaction(batchOps);

    const updatedSessions = await prisma.bookedSession.findMany({
      where: { id: { in: updatedSessionIds } },
      include: {
        zoom: true,
        assignments: { include: { staff: true, task: true } },
      },
      orderBy: { sequenceOrder: "asc" },
    });

    // 4. Sync Google Calendar events (FR-11)
    const calendarPreviews = [];
    for (const s of updatedSessions) {
      if (s.startTimeUtc && s.endTimeUtc && s.zoom && s.assignments[0]) {
        const primaryTrainer = s.assignments[0].staff;
        const syncRes = await syncSessionToGoogleCalendar({
          sessionId: s.id,
          title: s.title,
          startTimeUtc: s.startTimeUtc,
          endTimeUtc: s.endTimeUtc,
          studentEmail: enrollment.student.email,
          studentName: enrollment.student.fullName,
          studentTimezone: enrollment.student.timezone,
          trainerEmail: primaryTrainer.email,
          trainerName: primaryTrainer.fullName,
          trainerGoogleRefreshTokenEncrypted: primaryTrainer.googleRefreshToken,
          taskNames: s.assignments.map((a) => a.task.name),
          zoomUrl: s.zoom.meetingUrl,
          zoomPasscode: s.zoom.passcode,
          zoomHostKeyEncrypted: s.zoom.hostKeyEncrypted,
        });

        await prisma.bookedSession.update({
          where: { id: s.id },
          data: {
            studentCalendarEventId: syncRes.studentCalendarEventId,
            trainerCalendarEventId: syncRes.trainerCalendarEventId,
          },
        });
        calendarPreviews.push(syncRes);
      }
    }

    return NextResponse.json({
      confirmed: true,
      sessionsCount: updatedSessions.length,
      calendarSyncCount: calendarPreviews.length,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return NextResponse.json(
      { error: message || "Không thể chốt lịch trọn gói" },
      { status: message.includes("Xung đột") || message.includes("vừa được đặt") ? 409 : 500 }
    );
  } finally {
    if (lockToken) {
      await releaseDistributedLock(lockKey, lockToken);
    }
  }
}
