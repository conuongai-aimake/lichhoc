import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { apiErrorResponse } from "@/lib/api-error";

const patchCategorySchema = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  description: z.string().trim().max(300).optional(),
});

/**
 * Sửa tên / mô tả danh mục đầu việc (nếu đổi tên sẽ tự đồng bộ cập nhật toàn bộ đầu việc trong task_library).
 */
export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const body = await req.json();
    const parsed = patchCategorySchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { code: "INVALID_INPUT", error: "Dữ liệu cập nhật danh mục không hợp lệ" },
        { status: 400 }
      );
    }

    const existing = await prisma.taskCategory.findUnique({ where: { id } });
    if (!existing) {
      return NextResponse.json({ code: "NOT_FOUND", error: "Không tìm thấy danh mục." }, { status: 404 });
    }

    const nextName = parsed.data.name ?? existing.name;
    if (nextName !== existing.name) {
      const dup = await prisma.taskCategory.findUnique({ where: { name: nextName } });
      if (dup) {
        return NextResponse.json(
          { code: "DUPLICATE_CATEGORY", error: `Danh mục "${nextName}" đã tồn tại.` },
          { status: 409 }
        );
      }
    }

    const batchOps = [
      prisma.taskCategory.update({
        where: { id },
        data: {
          name: nextName,
          ...(parsed.data.description !== undefined ? { description: parsed.data.description } : {}),
        },
      }),
      ...(nextName !== existing.name
        ? [
            prisma.taskLibrary.updateMany({
              where: { category: existing.name },
              data: { category: nextName },
            }),
          ]
        : []),
    ];

    await prisma.$transaction(batchOps);
    const updated = await prisma.taskCategory.findUnique({ where: { id } });
    return NextResponse.json({ category: updated });
  } catch (error) {
    return apiErrorResponse("TASK_CATEGORY_UPDATE_FAILED", "Không thể cập nhật danh mục đầu việc", 500, error);
  }
}

/**
 * Xóa danh mục đầu việc (chuyển các đầu việc đang thuộc danh mục này về "Chung" để không mất dữ liệu).
 */
export async function DELETE(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const existing = await prisma.taskCategory.findUnique({ where: { id } });
    if (!existing) {
      return NextResponse.json({ code: "NOT_FOUND", error: "Không tìm thấy danh mục." }, { status: 404 });
    }

    if (existing.name === "Chung") {
      return NextResponse.json(
        { code: "CANNOT_DELETE_DEFAULT", error: 'Không thể xóa danh mục mặc định "Chung".' },
        { status: 400 }
      );
    }

    await prisma.$transaction([
      prisma.taskLibrary.updateMany({
        where: { category: existing.name },
        data: { category: "Chung" },
      }),
      prisma.taskCategory.delete({ where: { id } }),
    ]);

    return NextResponse.json({ deleted: true, id });
  } catch (error) {
    return apiErrorResponse("TASK_CATEGORY_DELETE_FAILED", "Không thể xóa danh mục đầu việc", 500, error);
  }
}
