import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { apiErrorResponse } from "@/lib/api-error";

const patchEnrollmentSchema = z.object({
  startDateUtc: z.string().datetime().optional(),
  endDateUtc: z.string().datetime().optional(),
  status: z.enum(["PENDING_BOOKING", "ACTIVE", "COMPLETED", "CANCELLED"]).optional(),
  rescheduleUsedCount: z.number().int().min(0).optional(),
  paidRescheduleApproved: z.boolean().optional(),
});

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const body = await req.json();
    const parsed = patchEnrollmentSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Dữ liệu cập nhật hồ sơ ghi danh không hợp lệ" }, { status: 400 });
    }
    const { startDateUtc, endDateUtc, ...rest } = parsed.data;
    const enrollment = await prisma.enrollment.update({
      where: { id },
      data: {
        ...rest,
        ...(startDateUtc ? { startDate: new Date(startDateUtc) } : {}),
        ...(endDateUtc ? { endDate: new Date(endDateUtc) } : {}),
      },
    });
    return NextResponse.json({ enrollment });
  } catch (error) {
    return apiErrorResponse("ENROLLMENT_UPDATE_FAILED", "Không thể cập nhật hồ sơ ghi danh", 500, error);
  }
}

export async function DELETE(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    await prisma.enrollment.delete({ where: { id } });
    return NextResponse.json({ deleted: true, id });
  } catch (error) {
    return apiErrorResponse("ENROLLMENT_DELETE_FAILED", "Không thể xóa hồ sơ ghi danh", 400, error);
  }
}
