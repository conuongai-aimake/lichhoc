import { NextResponse } from "next/server";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { apiErrorResponse } from "@/lib/api-error";

const patchMasterEventSchema = z.object({
  title: z.string().min(2).optional(),
  eventType: z.enum(["GROUP_RECURRING", "COHORT_EVENT"]).optional(),
  allowedTiers: z.array(z.enum(["COMMUNITY", "PRO", "ELITE", "COACHING", "ONBOARDING"])).optional(),
  taskIds: z.array(z.string()).optional(),
  trainerIds: z.array(z.string()).optional(),
  startTimeUtc: z.string().datetime().optional(),
  endTimeUtc: z.string().datetime().optional(),
  zoomId: z.string().nullable().optional(),
  maxCapacity: z.number().int().min(1).max(1000).optional(),
});

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const body = await req.json();
    const parsed = patchMasterEventSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Dữ liệu cập nhật sự kiện không hợp lệ" }, { status: 400 });
    }
    const { startTimeUtc, endTimeUtc, allowedTiers, taskIds, trainerIds, ...rest } = parsed.data;
    const event = await prisma.masterEvent.update({
      where: { id },
      data: {
        ...rest,
        ...(startTimeUtc ? { startTimeUtc: new Date(startTimeUtc) } : {}),
        ...(endTimeUtc ? { endTimeUtc: new Date(endTimeUtc) } : {}),
        ...(allowedTiers ? { allowedTiers: allowedTiers as Prisma.InputJsonValue } : {}),
        ...(taskIds ? { taskIds: taskIds as Prisma.InputJsonValue } : {}),
        ...(trainerIds ? { trainerIds: trainerIds as Prisma.InputJsonValue } : {}),
      },
    });
    return NextResponse.json({ event });
  } catch (error) {
    return apiErrorResponse("MASTER_EVENT_UPDATE_FAILED", "Không thể cập nhật sự kiện định kỳ", 500, error);
  }
}

export async function DELETE(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    await prisma.masterEvent.delete({ where: { id } });
    return NextResponse.json({ deleted: true, id });
  } catch (error) {
    return apiErrorResponse("MASTER_EVENT_DELETE_FAILED", "Không thể xóa sự kiện định kỳ", 400, error);
  }
}
