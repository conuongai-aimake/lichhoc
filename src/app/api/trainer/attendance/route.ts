import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { evaluateOvertimeImpact } from "@/engine";
import { apiErrorResponse } from "@/lib/api-error";
import { VIETNAM_TIMEZONE } from "@/lib/timezone";
import { syncWorkEventToSharedCalendar } from "@/lib/google-calendar";

const confirmCompletionSchema = z.object({
  bookedSessionId: z.string().min(1),
  status: z.enum(["COMPLETED", "NO_SHOW"]),
  actualEndTimeUtc: z.string().datetime().optional(),
  completedById: z.string().optional(),
  isAdminOverride: z.boolean().optional().default(false),
});

/**
 * SRS v1.1 Mục 4A: Lấy danh sách các phiên đã qua giờ kết thúc dự kiến nhưng CHƯA bấm Xác nhận Hoàn thành
 * (Bỏ hoàn toàn cơ chế auto-complete sau 24 giờ; cảnh báo đỏ nếu quá 2 giờ chưa xác nhận).
 */
export async function GET(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    const staffId = searchParams.get("staffId");
    const now = new Date();
    const twoHoursAgo = new Date(now.getTime() - 2 * 3_600_000);

    const pendingSessions = await prisma.bookedSession.findMany({
      where: {
        attendanceStatus: { in: ["PENDING", "PENDING_CONFIRMATION"] },
        endTimeUtc: { lt: now },
        ...(staffId ? { assignments: { some: { staffId } } } : {}),
      },
      include: {
        enrollment: {
          include: {
            student: { select: { fullName: true, email: true } },
            template: { select: { name: true } },
          },
        },
        assignments: {
          include: { staff: { select: { id: true, fullName: true, email: true } } },
        },
      },
      orderBy: { endTimeUtc: "asc" },
    });

    return NextResponse.json({
      pendingConfirmations: pendingSessions.map((s) => ({
        id: s.id,
        title: s.title,
        startTimeUtc: s.startTimeUtc,
        endTimeUtc: s.endTimeUtc,
        studentName: s.enrollment.student.fullName,
        programName: s.enrollment.template.name,
        staffNames: s.assignments.map((a) => a.staff.fullName),
        overdueOver2Hours: Boolean(s.endTimeUtc && s.endTimeUtc < twoHoursAgo),
      })),
    });
  } catch (error) {
    return apiErrorResponse("PENDING_CONFIRM_LIST_FAILED", "Không thể tải danh sách phiên chờ xác nhận", 500, error);
  }
}

/**
 * SRS v1.1 Mục 4A & 4B: Bắt buộc bấm [Xác nhận Hoàn thành] / [Học viên Vắng mặt],
 * ghi nhận Actual Duration + Overtime và kiểm tra Overlap Alert (đè ca kế tiếp / phá vỡ nghỉ 1,5h sau 5h).
 */
export async function POST(req: Request) {
  try {
    const body = await req.json();
    const parsed = confirmCompletionSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { code: "VALIDATION_ERROR", error: "Dữ liệu xác nhận phiên không hợp lệ", issues: parsed.error.issues },
        { status: 400 }
      );
    }

    const { bookedSessionId, status, actualEndTimeUtc, completedById, isAdminOverride } = parsed.data;
    const existing = await prisma.bookedSession.findUnique({
      where: { id: bookedSessionId },
      include: { assignments: true },
    });

    if (!existing) {
      return apiErrorResponse("SESSION_NOT_FOUND", "Không tìm thấy buổi học", 404);
    }

    const plannedStart = existing.startTimeUtc ?? new Date();
    const plannedEnd = existing.endTimeUtc ?? plannedStart;
    const actualEnd = actualEndTimeUtc ? new Date(actualEndTimeUtc) : plannedEnd;

    let plannedDurationMinutes = Math.max(
      0,
      Math.round((plannedEnd.getTime() - plannedStart.getTime()) / 60_000)
    );
    let actualDurationMinutes = plannedDurationMinutes;
    let overtimeMinutes = 0;
    let overtimeOverlapAlert = false;
    let alertMessages: string[] = [];

    if (status === "COMPLETED") {
      // Load other shifts on the same GMT+7 day for primary assigned staff to check Overlap Alert
      const primaryStaffId = existing.assignments[0]?.staffId;
      const otherSameDayShifts: Array<{ startUtc: Date; endUtc: Date }> = [];

      if (primaryStaffId) {
        const dayStart = new Date(plannedStart.getTime() - 18 * 3_600_000);
        const dayEnd = new Date(plannedStart.getTime() + 18 * 3_600_000);
        const targetDayKey = new Intl.DateTimeFormat("en-CA", { timeZone: VIETNAM_TIMEZONE }).format(plannedStart);

        const staffAssignments = await prisma.sessionTaskAssignment.findMany({
          where: {
            staffId: primaryStaffId,
            bookedSessionId: { not: bookedSessionId },
            startTimeUtc: { gte: dayStart, lte: dayEnd },
            bookedSession: { attendanceStatus: { not: "RESCHEDULED" } },
          },
        });

        for (const a of staffAssignments) {
          const dKey = new Intl.DateTimeFormat("en-CA", { timeZone: VIETNAM_TIMEZONE }).format(a.startTimeUtc);
          if (dKey === targetDayKey) {
            otherSameDayShifts.push({ startUtc: a.startTimeUtc, endUtc: a.endTimeUtc });
          }
        }
      }

      const impact = evaluateOvertimeImpact({
        plannedStartUtc: plannedStart,
        plannedEndUtc: plannedEnd,
        actualEndUtc: actualEnd,
        otherSameDayShifts,
      });

      plannedDurationMinutes = impact.plannedDurationMinutes;
      actualDurationMinutes = impact.actualDurationMinutes;
      overtimeMinutes = impact.overtimeMinutes;
      overtimeOverlapAlert = impact.hasOverlapAlert;
      alertMessages = impact.alertMessages;
    } else {
      actualDurationMinutes = 0;
      overtimeMinutes = 0;
    }

    const session = await prisma.bookedSession.update({
      where: { id: bookedSessionId },
      data: {
        attendanceStatus: status,
        actualEndTimeUtc: status === "COMPLETED" ? actualEnd : null,
        plannedDurationMinutes,
        actualDurationMinutes,
        overtimeMinutes,
        overtimeOverlapAlert,
        completedById: completedById ?? null,
        completedAtUtc: new Date(),
      },
    });

    if (isAdminOverride || overtimeOverlapAlert) {
      await prisma.auditLog.create({
        data: {
          actorId: completedById ?? null,
          action: isAdminOverride ? "ADMIN_OVERRIDE_COMPLETION" : "OVERTIME_OVERLAP_ALERT",
          targetType: "BookedSession",
          targetId: session.id,
          details: { status, overtimeMinutes, overtimeOverlapAlert, alertMessages },
        },
      });
    }

    if (overtimeOverlapAlert) {
      await syncWorkEventToSharedCalendar({
        title: `${existing.title} (+${overtimeMinutes}p Overtime)`,
        category: "OVERTIME_ALERT",
        startTimeUtc: plannedEnd,
        endTimeUtc: actualEnd.getTime() > plannedEnd.getTime() ? actualEnd : new Date(plannedEnd.getTime() + 15 * 60_000),
        descriptionLines: alertMessages,
        remindersMinutes: [0, 5],
      });
    }

    return NextResponse.json({
      session,
      overtimeSummary: {
        plannedDurationMinutes,
        actualDurationMinutes,
        overtimeMinutes,
        overtimeOverlapAlert,
        alertMessages,
      },
    });
  } catch (error) {
    return apiErrorResponse("ATTENDANCE_CONFIRM_FAILED", "Không thể xác nhận hoàn thành buổi học", 500, error);
  }
}
