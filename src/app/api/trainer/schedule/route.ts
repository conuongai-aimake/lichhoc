import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { decryptSecret } from "@/lib/crypto";
import { apiErrorResponse, parsePagination } from "@/lib/api-error";

/**
 * SRS NFR Security & Actor Trainer:
 * Chỉ giải mã và hiển thị Host Key (6 số) cho đúng giảng viên phụ trách buổi học đó.
 */
export async function GET(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    const staffId = searchParams.get("staffId");
    const { limit, offset } = parsePagination(searchParams);

    if (!staffId) {
      return NextResponse.json({ code: "MISSING_STAFF_ID", error: "Thiếu tham số staffId" }, { status: 400 });
    }

    const where = {
      staffId,
      bookedSession: { attendanceStatus: { not: "RESCHEDULED" as const } },
    };

    const [assignments, total] = await Promise.all([
      prisma.sessionTaskAssignment.findMany({
        where,
        include: {
          task: true,
          bookedSession: {
            include: {
              zoom: true,
              enrollment: {
                include: {
                  student: { select: { id: true, fullName: true, email: true, timezone: true } },
                  template: { select: { name: true, tier: true } },
                },
              },
            },
          },
        },
        orderBy: { startTimeUtc: "asc" },
        take: limit,
        skip: offset,
      }),
      prisma.sessionTaskAssignment.count({ where }),
    ]);

    const schedule = assignments.map((a) => ({
      assignmentId: a.id,
      bookedSessionId: a.bookedSessionId,
      sessionTitle: a.bookedSession.title,
      sequenceOrder: a.bookedSession.sequenceOrder,
      sessionMode: a.bookedSession.sessionMode,
      taskName: a.task.name,
      startTimeUtc: a.startTimeUtc,
      endTimeUtc: a.endTimeUtc,
      attendanceStatus: a.bookedSession.attendanceStatus,
      student: a.bookedSession.enrollment.student,
      programName: a.bookedSession.enrollment.template.name,
      zoom: a.bookedSession.zoom
        ? {
            label: a.bookedSession.zoom.label,
            meetingUrl: a.bookedSession.zoom.meetingUrl,
            meetingId: a.bookedSession.zoom.meetingId,
            passcode: a.bookedSession.zoom.passcode,
            // Strictly decrypted ONLY for the assigned staffId!
            hostKey: decryptSecret(a.bookedSession.zoom.hostKeyEncrypted),
          }
        : null,
    }));

    return NextResponse.json({ schedule, pagination: { limit, offset, total } });
  } catch (error) {
    return apiErrorResponse("TRAINER_SCHEDULE_FAILED", "Không thể tải lịch giảng viên", 500, error);
  }
}
