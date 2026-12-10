import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";

/**
 * SRS FR-06: Xác thực hồ sơ học viên theo Magic Link token.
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
          where: { attendanceStatus: { not: "RESCHEDULED" } },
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
        { status: 404 }
      );
    }

    return NextResponse.json({ enrollment });
  } catch (error) {
    return NextResponse.json(
      { error: "Không thể tải hồ sơ đặt lịch", detail: String(error) },
      { status: 500 }
    );
  }
}
