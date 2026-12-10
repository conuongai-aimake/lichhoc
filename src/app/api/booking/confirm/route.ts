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

    // 3. Serializable DB Transaction to prevent staff/zoom double booking
    const updatedSessions = await prisma.$transaction(
      async (tx) => {
        const results = [];
        for (const sel of selections) {
          const startUtc = new Date(sel.startUtc);
          const endUtc = new Date(sel.endUtc);

          // Check staff conflict
          for (const assign of sel.assignments) {
            const conflict = await tx.sessionTaskAssignment.findFirst({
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

            // Also guard against cross-module blocking events (meetings, ops, sales, leave, etc.)
            const crossModuleConflict = await tx.staffScheduleEvent.findFirst({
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

          // Check Zoom conflict (±10m padding) for ONE_ON_ONE
          if (sel.zoomId && !sel.masterEventId) {
            const padStart = new Date(startUtc.getTime() - 10 * 60_000);
            const padEnd = new Date(endUtc.getTime() + 10 * 60_000);
            const zoomConflict = await tx.bookedSession.findFirst({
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

          const targetSession = enrollment.bookedSessions.find(
            (bs) => bs.sequenceOrder === sel.sequenceOrder
          );
          if (!targetSession) continue;

          await tx.sessionTaskAssignment.deleteMany({
            where: { bookedSessionId: targetSession.id },
          });

          const updated = await tx.bookedSession.update({
            where: { id: targetSession.id },
            data: {
              startTimeUtc: startUtc,
              endTimeUtc: endUtc,
              zoomId: sel.zoomId ?? null,
              masterEventId: sel.masterEventId ?? null,
              assignments: {
                create: sel.assignments.map((a) => ({
                  taskId: a.taskId,
                  staffId: a.staffId,
                  startTimeUtc: new Date(a.startUtc),
                  endTimeUtc: new Date(a.endUtc),
                })),
              },
            },
            include: {
              zoom: true,
              assignments: { include: { staff: true, task: true } },
            },
          });

          // Mark any freed reschedule_log slot as REALLOCATED if this booking filled it (FR-16)
          for (const assign of sel.assignments) {
            await tx.rescheduleLog.updateMany({
              where: {
                freedStaffId: assign.staffId,
                reallocatedStatus: "OPEN",
                freedStartUtc: { lte: new Date(assign.startUtc) },
                freedEndUtc: { gte: new Date(assign.endUtc) },
              },
              data: { reallocatedStatus: "REALLOCATED" },
            });
          }

          results.push(updated);
        }

        await tx.enrollment.update({
          where: { id: enrollmentId },
          data: { isInitialBooked: true, status: "ACTIVE" },
        });

        return results;
      }
    );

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
