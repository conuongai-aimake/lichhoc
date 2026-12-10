import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";

/**
 * SRS FR-10: Operator xác nhận đã thu phí dời lịch từ lượt thứ 3 trở đi.
 */
export async function POST(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const enrollment = await prisma.enrollment.update({
      where: { id },
      data: { paidRescheduleApproved: true },
    });
    return NextResponse.json({ enrollment });
  } catch (error) {
    return NextResponse.json(
      { error: "Không thể xác nhận thu phí dời lịch", detail: String(error) },
      { status: 500 }
    );
  }
}
