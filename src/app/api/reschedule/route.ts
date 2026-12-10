import { NextResponse } from "next/server";
import crypto from "crypto";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { evaluateDominoReschedule } from "@/engine";
import { acquireDistributedLock, releaseDistributedLock } from "@/lib/lock";
import { apiErrorResponse } from "@/lib/api-error";
import { cancelSharedCalendarEvent, syncWorkEventToSharedCalendar } from "@/lib/google-calendar";

const assignmentSchema = z.object({
  taskId: z.string().min(1),
  staffId: z.string().min(1),
  startUtc: z.string().datetime(),
  endUtc: z.string().datetime(),
});

const rescheduleSchema = z.object({
  enrollmentId: z.string().min(1),
  actorId: z.string().min(1),
  targetSessionId: z.string().min(1),
  proposedStartUtc: z.string().datetime(),
  proposedEndUtc: z.string().datetime(),
  proposedZoomId: z.string().nullable().optional(),
  proposedMasterEventId: z.string().nullable().optional(),
  proposedAssignments: z.array(assignmentSchema).optional().default([]),
  subsequentProposedSlots: z
    .array(
      z.object({
        sequenceOrder: z.number().int().min(1),
        startUtc: z.string().datetime(),
        endUtc: z.string().datetime(),
        zoomId: z.string().nullable().optional(),
        masterEventId: z.string().nullable().optional(),
        assignments: z.array(assignmentSchema).optional().default([]),
      })
    )
    .optional(),
  isOperatorOverride: z.boolean().optional().default(false),
});

/**
 * SRS FR-08, FR-09, FR-10: Xử lý dời lịch (chặn <24h, Domino Cách 1, hạn mức 2 lượt miễn phí & thu phí,
 * kiểm tra trùng lịch nhân sự/Zoom thực tế, cấp phát lại phân công + phòng Zoom, ghi reschedule_logs & đồng bộ Lịch chung).
 */
export async function POST(req: Request) {
  try {
    const body = await req.json();
    const parsed = rescheduleSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Dữ liệu dời lịch không hợp lệ", issues: parsed.error.issues },
        { status: 400 }
      );
    }

    const input = parsed.data;
    const [targetSession, feeSetting] = await Promise.all([
      prisma.bookedSession.findUnique({
        where: { id: input.targetSessionId },
        include: { assignments: true },
      }),
      prisma.systemSetting.findUnique({ where: { key: "RESCHEDULE_FEE_VND" } }),
    ]);

    if (!targetSession) {
      return NextResponse.json(
        { error: "Buổi học không tồn tại hoặc đã bị xóa. Vui lòng bấm Làm mới danh sách." },
        { status: 404 }
      );
    }

    if (targetSession.attendanceStatus === "RESCHEDULED") {
      return NextResponse.json(
        { error: "Buổi học này đã được dời lịch trước đó. Vui lòng bấm Làm mới danh sách." },
        { status: 409 }
      );
    }

    if (!targetSession.startTimeUtc || !targetSession.endTimeUtc) {
      return NextResponse.json(
        { error: "Buổi học chưa có khung giờ bắt đầu/kết thúc nên không thể dời lịch." },
        { status: 400 }
      );
    }

    const effectiveEnrollmentId = targetSession.enrollmentId;
    const [enrollment, allEnrollmentSessions] = await Promise.all([
      prisma.enrollment.findUnique({
        where: { id: effectiveEnrollmentId },
        include: { template: true },
      }),
      prisma.bookedSession.findMany({
        where: { enrollmentId: effectiveEnrollmentId },
        include: { assignments: true },
        orderBy: { sequenceOrder: "asc" },
      }),
    ]);

    if (!enrollment) {
      return NextResponse.json({ error: "Không tìm thấy hồ sơ ghi danh" }, { status: 404 });
    }

    const activeSessions = allEnrollmentSessions.filter(
      (s) => s.attendanceStatus !== "RESCHEDULED" && s.startTimeUtc && s.endTimeUtc
    );
    if (!activeSessions.some((s) => s.id === targetSession.id)) {
      activeSessions.push(targetSession);
      activeSessions.sort((a, b) => a.sequenceOrder - b.sequenceOrder);
    }

    const evaluation = evaluateDominoReschedule({
      nowUtc: new Date(),
      allSessions: activeSessions.map((s) => ({
        id: s.id,
        sequenceOrder: s.sequenceOrder,
        startUtc: s.startTimeUtc!,
        endUtc: s.endTimeUtc!,
      })),
      targetSessionId: input.targetSessionId,
      proposedStartUtc: new Date(input.proposedStartUtc),
      proposedEndUtc: new Date(input.proposedEndUtc),
      subsequentProposedSlots: input.subsequentProposedSlots?.map((p) => ({
        sequenceOrder: p.sequenceOrder,
        startUtc: new Date(p.startUtc),
        endUtc: new Date(p.endUtc),
      })),
      startDateUtc: enrollment.startDate,
      endDateUtc: enrollment.endDate,
      maxSessionsPerWeek: enrollment.template.maxSessionsPerWeek,
      minHoursBetweenSessions: enrollment.template.minHoursBetweenSessions,
      rescheduleUsedCount: enrollment.rescheduleUsedCount,
      freeRescheduleLimit: enrollment.template.freeRescheduleLimit,
      paidRescheduleApproved: enrollment.paidRescheduleApproved,
      defaultFeeVnd: Number(feeSetting?.value ?? 200000),
      isOperatorOverride: input.isOperatorOverride,
    });

    if (!evaluation.allowed) {
      return NextResponse.json(
        {
          error: evaluation.errors[0] ?? "Không đủ điều kiện dời lịch",
          evaluation,
        },
        { status: evaluation.requiresFeePayment ? 402 : 400 }
      );
    }

    // Commit reschedule using Distributed Lock + Cloudflare D1 Atomic Batch Transaction (prisma.$transaction([...]))
    const lockKey = `reschedule:${enrollment.id}`;
    const lock = await acquireDistributedLock(lockKey, 20);
    if (!lock.acquired) {
      return NextResponse.json(
        { error: "Hệ thống đang xử lý yêu cầu dời lịch khác. Vui lòng thử lại sau vài giây." },
        { status: 409 }
      );
    }

    const createdSessionIds: string[] = [];
    const oldCalendarEventIds: string[] = [];

    try {
      const affectedSessions = activeSessions.filter((s) =>
        evaluation.affectedSequenceOrders.includes(s.sequenceOrder)
      );
      const affectedOldIds = affectedSessions.map((s) => s.id);
      for (const s of affectedSessions) {
        if (s.trainerCalendarEventId) oldCalendarEventIds.push(s.trainerCalendarEventId);
      }

      const plannedItems = affectedSessions.map((oldSess) => {
        const isTarget = oldSess.id === input.targetSessionId;
        if (isTarget) {
          return {
            oldSess,
            isTarget: true,
            startUtc: new Date(input.proposedStartUtc),
            endUtc: new Date(input.proposedEndUtc),
            zoomId: input.proposedZoomId !== undefined ? input.proposedZoomId : oldSess.zoomId,
            masterEventId:
              input.proposedMasterEventId !== undefined
                ? input.proposedMasterEventId
                : oldSess.masterEventId,
            assignments: input.proposedAssignments,
          };
        }
        const found = input.subsequentProposedSlots!.find(
          (p) => p.sequenceOrder === oldSess.sequenceOrder
        )!;
        return {
          oldSess,
          isTarget: false,
          startUtc: new Date(found.startUtc),
          endUtc: new Date(found.endUtc),
          zoomId: found.zoomId !== undefined ? found.zoomId : oldSess.zoomId,
          masterEventId:
            found.masterEventId !== undefined ? found.masterEventId : oldSess.masterEventId,
          assignments: found.assignments ?? [],
        };
      });

      // Kiểm tra chống đặt trùng thời gian thực cho Giảng viên & Phòng One Zoom (±10 phút)
      for (const item of plannedItems) {
        if (item.zoomId && item.oldSess.sessionMode === "ONE_ON_ONE") {
          const padStart = new Date(item.startUtc.getTime() - 10 * 60_000);
          const padEnd = new Date(item.endUtc.getTime() + 10 * 60_000);
          const zoomConflict = await prisma.bookedSession.findFirst({
            where: {
              id: { notIn: affectedOldIds },
              zoomId: item.zoomId,
              attendanceStatus: { not: "RESCHEDULED" },
              startTimeUtc: { lt: padEnd },
              endTimeUtc: { gt: padStart },
            },
            select: { id: true, title: true },
          });
          if (zoomConflict) {
            return NextResponse.json(
              {
                error: `Phòng Zoom cho Buổi ${item.oldSess.sequenceOrder} vừa được người khác đặt. Vui lòng quét lại khung giờ trống.`,
              },
              { status: 409 }
            );
          }
        }

        for (const asgn of item.assignments) {
          const asgnStart = new Date(asgn.startUtc);
          const asgnEnd = new Date(asgn.endUtc);
          const [staffConflict, eventConflict] = await Promise.all([
            prisma.sessionTaskAssignment.findFirst({
              where: {
                bookedSessionId: { notIn: affectedOldIds },
                bookedSession: { attendanceStatus: { not: "RESCHEDULED" } },
                staffId: asgn.staffId,
                startTimeUtc: { lt: asgnEnd },
                endTimeUtc: { gt: asgnStart },
              },
              select: { id: true },
            }),
            prisma.staffScheduleEvent.findFirst({
              where: {
                staffId: asgn.staffId,
                status: "ACTIVE",
                blocksBooking: true,
                startTimeUtc: { lt: asgnEnd },
                endTimeUtc: { gt: asgnStart },
              },
              select: { id: true, title: true },
            }),
          ]);

          if (staffConflict || eventConflict) {
            return NextResponse.json(
              {
                error: `Giảng viên cho Buổi ${item.oldSess.sequenceOrder} vừa có lịch bận mới trong khung giờ này. Vui lòng quét lại khung giờ trống.`,
              },
              { status: 409 }
            );
          }
        }
      }

      const batchOps = [];

      for (const item of plannedItems) {
        const { oldSess, isTarget } = item;
        const newSessionId = `rs_${crypto.randomBytes(10).toString("hex")}`;
        createdSessionIds.push(newSessionId);
        const plannedDurationMinutes = Math.max(
          15,
          Math.round((item.endUtc.getTime() - item.startUtc.getTime()) / 60_000)
        );

        batchOps.push(
          prisma.bookedSession.update({
            where: { id: oldSess.id },
            data: { attendanceStatus: "RESCHEDULED" },
          })
        );

        batchOps.push(
          prisma.bookedSession.create({
            data: {
              id: newSessionId,
              enrollmentId: enrollment.id,
              masterEventId: item.masterEventId ?? null,
              sequenceOrder: oldSess.sequenceOrder,
              title: oldSess.title,
              sessionMode: oldSess.sessionMode,
              startTimeUtc: item.startUtc,
              endTimeUtc: item.endUtc,
              plannedDurationMinutes,
              zoomId: item.zoomId ?? null,
              attendanceStatus: "PENDING",
              rescheduledFromId: oldSess.id,
            },
          })
        );

        for (const asgn of item.assignments) {
          batchOps.push(
            prisma.sessionTaskAssignment.create({
              data: {
                bookedSessionId: newSessionId,
                taskId: asgn.taskId,
                staffId: asgn.staffId,
                startTimeUtc: new Date(asgn.startUtc),
                endTimeUtc: new Date(asgn.endUtc),
              },
            })
          );
        }

        batchOps.push(
          prisma.rescheduleLog.create({
            data: {
              enrollmentId: enrollment.id,
              actorId: input.actorId,
              oldSessionId: oldSess.id,
              newSessionId,
              freedStartUtc: oldSess.startTimeUtc!,
              freedEndUtc: oldSess.endTimeUtc!,
              freedStaffId: oldSess.assignments[0]?.staffId ?? null,
              isPaidReschedule: evaluation.isPaidReschedule,
              feeAmount: isTarget ? evaluation.feeAmount : 0,
              reallocatedStatus: "OPEN",
            },
          })
        );
      }

      // Increment reschedule_used_count by 1 (Domino chain counts as 1 reschedule per FR-10)
      batchOps.push(
        prisma.enrollment.update({
          where: { id: enrollment.id },
          data: {
            rescheduleUsedCount: { increment: 1 },
            paidRescheduleApproved: false,
          },
        })
      );

      await prisma.$transaction(batchOps);
    } finally {
      await releaseDistributedLock(lockKey, lock.token);
    }

    // Hủy sự kiện cũ trên Lịch chung & đồng bộ các buổi vừa dời lên Freedom – Lịch chung
    for (const oldEvtId of oldCalendarEventIds) {
      try {
        await cancelSharedCalendarEvent(oldEvtId);
      } catch (calErr) {
        console.warn(
          `[RESCHEDULE_CALENDAR_CANCEL_WARN] eventId=${oldEvtId} error=${calErr instanceof Error ? calErr.message : String(calErr)}`
        );
      }
    }

    const syncedSessions = await prisma.bookedSession.findMany({
      where: { id: { in: createdSessionIds } },
      include: {
        zoom: { select: { label: true, meetingUrl: true, passcode: true } },
        enrollment: {
          include: {
            student: { select: { fullName: true, email: true } },
          },
        },
        assignments: {
          include: {
            staff: { select: { fullName: true, email: true } },
            task: { select: { name: true } },
          },
        },
      },
    });

    for (const sess of syncedSessions) {
      if (!sess.startTimeUtc || !sess.endTimeUtc) continue;
      const trainerNames = Array.from(new Set(sess.assignments.map((a) => a.staff.fullName)));
      const trainerEmails = Array.from(new Set(sess.assignments.map((a) => a.staff.email)));
      const taskNames = sess.assignments.map((a) => a.task.name);
      try {
        const calRes = await syncWorkEventToSharedCalendar({
          sourceKey: `booked:${sess.id}`,
          title: `${sess.title} — HV: ${sess.enrollment.student.fullName}${trainerNames.length ? ` | GV: ${trainerNames.join(", ")}` : ""}`,
          category: sess.sessionMode === "GROUP_RECURRING" ? "GROUP_COACHING" : "COACHING_1_1",
          startTimeUtc: sess.startTimeUtc,
          endTimeUtc: sess.endTimeUtc,
          location: sess.zoom?.meetingUrl ?? undefined,
          descriptionLines: [
            `Học viên: ${sess.enrollment.student.fullName} (${sess.enrollment.student.email})`,
            trainerNames.length ? `Giảng viên phụ trách: ${trainerNames.join(", ")}` : "",
            taskNames.length ? `Hạng mục công việc: ${taskNames.join(" -> ")}` : "",
            sess.zoom
              ? `Link One Zoom: ${sess.zoom.meetingUrl} | Passcode: ${sess.zoom.passcode}`
              : "",
            `Lưu ý: Buổi học vừa được dời lịch. Host Key chỉ hiển thị tại Cổng Giảng viên.`,
          ].filter(Boolean),
          attendeeEmails: [sess.enrollment.student.email, ...trainerEmails],
        });
        if (calRes.eventId) {
          await prisma.bookedSession.update({
            where: { id: sess.id },
            data: { trainerCalendarEventId: calRes.eventId },
          });
        }
      } catch (calErr) {
        console.warn(
          `[RESCHEDULE_CALENDAR_SYNC_WARN] sessionId=${sess.id} error=${calErr instanceof Error ? calErr.message : String(calErr)}`
        );
      }
    }

    return NextResponse.json({
      rescheduled: true,
      requiresDominoReschedule: evaluation.requiresDominoReschedule,
      affectedSequenceOrders: evaluation.affectedSequenceOrders,
      isPaidReschedule: evaluation.isPaidReschedule,
      feeAmount: evaluation.feeAmount,
    });
  } catch (error) {
    return apiErrorResponse("RESCHEDULE_FAILED", "Lỗi khi thực hiện dời lịch.", 500, error);
  }
}
