import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { apiErrorResponse } from "@/lib/api-error";

export const dynamic = "force-dynamic";

/**
 * SRS FR-06: Xác thực hồ sơ học viên theo Magic Link token.
 * Tự đồng bộ trạng thái nếu có buổi đã bị xóa/mở lại (khôi phục buổi thiếu từ Template & đặt lại isInitialBooked = false).
 */
export async function GET(
  _req: Request,
  context: { params: Promise<{ magicToken: string }> }
) {
  try {
    const { magicToken } = await context.params;
    const enrollment = await prisma.enrollment.findUnique({
      where: { magicToken },
      include: {
        student: { select: { id: true, email: true, fullName: true, timezone: true } },
        template: {
          include: { templateSessions: { orderBy: { sequenceOrder: "asc" } } },
        },
        bookedSessions: {
          include: {
            zoom: { select: { id: true, label: true, meetingUrl: true, passcode: true } },
            assignments: {
              include: {
                staff: { select: { id: true, fullName: true } },
                task: { select: { id: true, name: true, durationMinutes: true } },
              },
            },
          },
          orderBy: { sequenceOrder: "asc" },
        },
      },
    });

    if (!enrollment) {
      return NextResponse.json(
        { error: "Magic Link không hợp lệ hoặc đã hết hạn." },
        { status: 404, headers: { "Cache-Control": "no-store" } }
      );
    }

    let activeSessions = enrollment.bookedSessions.filter(
      (s) => s.attendanceStatus !== "RESCHEDULED"
    );

    // Tự phục hồi nếu trước đây có buổi bị xóa cứng khỏi DB (để Magic Link luôn đồng bộ đủ N buổi từ Template)
    const existingOrders = new Set(activeSessions.map((s) => s.sequenceOrder));
    const missingTemplates = enrollment.template.templateSessions.filter(
      (ts) => !existingOrders.has(ts.sequenceOrder)
    );

    if (missingTemplates.length > 0) {
      const healOps = [
        ...missingTemplates.map((ts) =>
          prisma.bookedSession.create({
            data: {
              enrollmentId: enrollment.id,
              sequenceOrder: ts.sequenceOrder,
              title: ts.title,
              sessionMode: ts.sessionMode,
              attendanceStatus: "PENDING",
            },
          })
        ),
        prisma.enrollment.update({
          where: { id: enrollment.id },
          data: { isInitialBooked: false, status: "PENDING_BOOKING" },
        }),
      ];
      await prisma.$transaction(healOps);

      const reloaded = await prisma.bookedSession.findMany({
        where: { enrollmentId: enrollment.id },
        include: {
          zoom: { select: { id: true, label: true, meetingUrl: true, passcode: true } },
          assignments: {
            include: {
              staff: { select: { id: true, fullName: true } },
              task: { select: { id: true, name: true, durationMinutes: true } },
            },
          },
        },
        orderBy: { sequenceOrder: "asc" },
      });
      activeSessions = reloaded.filter((s) => s.attendanceStatus !== "RESCHEDULED");
    }

    const hasUnbookedSession = activeSessions.some((s) => !s.startTimeUtc || !s.endTimeUtc);
    const effectiveIsInitialBooked = enrollment.isInitialBooked && !hasUnbookedSession && activeSessions.length > 0;

    return NextResponse.json(
      {
        enrollment: {
          ...enrollment,
          isInitialBooked: effectiveIsInitialBooked,
          bookedSessions: activeSessions,
        },
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    return apiErrorResponse("MAGIC_LINK_LOAD_FAILED", "Không thể tải hồ sơ đặt lịch", 500, error);
  }
}
