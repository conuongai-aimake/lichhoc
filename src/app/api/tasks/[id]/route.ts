import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { apiErrorResponse } from "@/lib/api-error";

const patchTaskSchema = z.object({
  name: z.string().min(2).optional(),
  category: z.string().trim().min(1).max(80).optional(),
  description: z.string().optional(),
  durationMinutes: z.number().int().min(15).max(300).optional(),
  bufferMinutes: z.number().int().min(0).max(60).optional(),
});

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const body = await req.json();
    const parsed = patchTaskSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Dữ liệu cập nhật đầu việc không hợp lệ" }, { status: 400 });
    }
    if (parsed.data.category) {
      await prisma.taskCategory.upsert({
        where: { name: parsed.data.category },
        update: {},
        create: { name: parsed.data.category, description: "" },
      });
    }
    const task = await prisma.taskLibrary.update({ where: { id }, data: parsed.data });
    return NextResponse.json({ task });
  } catch (error) {
    return apiErrorResponse("TASK_UPDATE_FAILED", "Không thể cập nhật đầu việc", 500, error);
  }
}

export async function DELETE(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    await prisma.taskLibrary.delete({ where: { id } });
    return NextResponse.json({ deleted: true, id });
  } catch (error) {
    return apiErrorResponse(
      "TASK_DELETE_FAILED",
      "Không thể xóa đầu việc (đầu việc đang được gán cho buổi học đã đặt)",
      400,
      error
    );
  }
}
