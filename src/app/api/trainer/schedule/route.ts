import { NextResponse, type NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { decryptSecret } from "@/lib/crypto";
import { apiErrorResponse, parsePagination } from "@/lib/api-error";
import { SESSION_COOKIE_NAME, userHasRole, verifySessionToken } from "@/lib/session";

/**
 * SRS NFR Security & Actor Trainer:
 * Chỉ giải mã và hiển thị Host Key (6 số) cho đúng giảng viên phụ trách buổi học đó (hoặc ADMIN).
 */
export async function GET(req: NextRequest) {
  try {
    const token = req.cookies.get(SESSION_COOKIE_NAME)?.value;
    const actor = await verifySessionToken(token);
    if (!actor) {
      return NextResponse.json(
        { code: "UNAUTHORIZED", error: "Vui lòng đăng nhập." },
        { status: 401 }
      );
    }

    const isAdmin = userHasRole(actor, "ADMIN");
    const searchParams = req.nextUrl.searchParams;
    const requestedStaffId = searchParams.get("staffId");
    const { limit, offset } = parsePagination(searchParams);

    if (!isAdmin && requestedStaffId && requestedStaffId !== actor.userId) {
      return NextResponse.json(
        { code: "FORBIDDEN", error: "Bạn chỉ có quyền xem lịch giảng dạy và Host Key của chính mình." },
        { status: 403 }
      );
    }

    const staffId = isAdmin ? requestedStaffId || actor.userId : actor.userId;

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
            // Strictly decrypted ONLY for the assigned staffId (or ADMIN)!
            hostKey: decryptSecret(a.bookedSession.zoom.hostKeyEncrypted),
          }
        : null,
    }));

    return NextResponse.json({ schedule, pagination: { limit, offset, total } });
  } catch (error) {
    return apiErrorResponse("TRAINER_SCHEDULE_FAILED", "Không thể tải lịch giảng viên", 500, error);
  }
}
