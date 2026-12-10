import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { apiErrorResponse } from "@/lib/api-error";

const PROGRAM_TIERS = ["COMMUNITY", "PRO", "ELITE", "COACHING", "ONBOARDING"] as const;

const patchTemplateSchema = z.object({
  name: z.string().min(2).optional(),
  tier: z.enum(PROGRAM_TIERS).optional(),
  durationPreset: z.enum(["W4", "W8", "M3", "M6", "M12"]).optional(),
  maxSessionsPerWeek: z.number().int().min(1).max(7).optional(),
  minHoursBetweenSessions: z.number().int().min(0).max(168).optional(),
  freeRescheduleLimit: z.number().int().min(0).max(10).optional(),
});

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const body = await req.json();
    const parsed = patchTemplateSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Dữ liệu cập nhật Program Template không hợp lệ" }, { status: 400 });
    }
    const template = await prisma.programTemplate.update({
      where: { id },
      data: parsed.data,
      include: { templateSessions: { orderBy: { sequenceOrder: "asc" } } },
    });
    return NextResponse.json({ template });
  } catch (error) {
    return apiErrorResponse("TEMPLATE_UPDATE_FAILED", "Không thể cập nhật Program Template", 500, error);
  }
}

export async function DELETE(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    await prisma.programTemplate.delete({ where: { id } });
    return NextResponse.json({ deleted: true, id });
  } catch (error) {
    return apiErrorResponse(
      "TEMPLATE_DELETE_FAILED",
      "Không thể xóa Program Template (đang có học viên ghi danh gói này)",
      400,
      error
    );
  }
}
