import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";

const attendanceSchema = z.object({
  bookedSessionId: z.string().min(1),
  status: z.enum(["COMPLETED", "NO_SHOW"]),
});

/**
 * SRS FR-13: Điểm danh thủ công [Hoàn thành] / [Học viên Vắng mặt].
 */
export async function POST(req: Request) {
  try {
    const body = await req.json();
    const parsed = attendanceSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Trạng thái điểm danh không hợp lệ" }, { status: 400 });
    }

    const session = await prisma.bookedSession.update({
      where: { id: parsed.data.bookedSessionId },
      data: { attendanceStatus: parsed.data.status },
    });

    return NextResponse.json({ session });
  } catch (error) {
    return NextResponse.json(
      { error: "Không thể cập nhật điểm danh", detail: String(error) },
      { status: 500 }
    );
  }
}

/**
 * SRS FR-13 Auto-Complete Job: Sau 24h kết thúc buổi học chưa điểm danh -> tự động chuyển Hoàn thành & cảnh báo kiểm tra.
 */
export async function PATCH() {
  try {
    const cutoff = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const overdueSessions = await prisma.bookedSession.findMany({
      where: {
        attendanceStatus: "PENDING",
        endTimeUtc: { lt: cutoff },
      },
      select: { id: true, title: true, endTimeUtc: true },
    });

    if (overdueSessions.length > 0) {
      await prisma.bookedSession.updateMany({
        where: { id: { in: overdueSessions.map((s) => s.id) } },
        data: { attendanceStatus: "COMPLETED" },
      });
    }

    return NextResponse.json({
      autoCompletedCount: overdueSessions.length,
      flaggedForAudit: overdueSessions,
    });
  } catch (error) {
    return NextResponse.json(
      { error: "Lỗi chạy tự động điểm danh 24h", detail: String(error) },
      { status: 500 }
    );
  }
}
