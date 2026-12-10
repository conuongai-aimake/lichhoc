import { NextResponse, type NextRequest } from "next/server";
import type { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { apiErrorResponse, parsePagination } from "@/lib/api-error";

const createCategorySchema = z.object({
  name: z.string().trim().min(1, "Tên danh mục không được để trống").max(80),
  description: z.string().trim().max(300).optional().default(""),
});

/**
 * Danh sách danh mục đầu việc đã lưu (có phân trang, tìm kiếm & đếm số đầu việc thuộc từng danh mục).
 */
export async function GET(req: NextRequest) {
  try {
    const searchParams = req.nextUrl.searchParams;
    const { limit, offset } = parsePagination(searchParams);
    const search = (searchParams.get("search") ?? "").trim();

    const where: Prisma.TaskCategoryWhereInput = search
      ? {
          OR: [{ name: { contains: search } }, { description: { contains: search } }],
        }
      : {};

    const [categories, total, allTasks] = await Promise.all([
      prisma.taskCategory.findMany({
        where,
        orderBy: { name: "asc" },
        take: limit,
        skip: offset,
      }),
      prisma.taskCategory.count({ where }),
      prisma.taskLibrary.findMany({ select: { category: true } }),
    ]);

    const countMap = new Map<string, number>();
    for (const t of allTasks) {
      const cat = t.category || "Chung";
      countMap.set(cat, (countMap.get(cat) ?? 0) + 1);
    }

    return NextResponse.json({
      categories: categories.map((c) => ({
        ...c,
        taskCount: countMap.get(c.name) ?? 0,
      })),
      pagination: { limit, offset, total },
    });
  } catch (error) {
    return apiErrorResponse("TASK_CATEGORIES_LIST_FAILED", "Không thể tải danh sách danh mục đầu việc", 500, error);
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const parsed = createCategorySchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { code: "INVALID_INPUT", error: "Dữ liệu danh mục không hợp lệ", issues: parsed.error.issues },
        { status: 400 }
      );
    }

    const existing = await prisma.taskCategory.findUnique({ where: { name: parsed.data.name } });
    if (existing) {
      return NextResponse.json(
        { code: "DUPLICATE_CATEGORY", error: `Danh mục "${parsed.data.name}" đã tồn tại.` },
        { status: 409 }
      );
    }

    const category = await prisma.taskCategory.create({
      data: parsed.data,
    });
    return NextResponse.json({ category: { ...category, taskCount: 0 } }, { status: 201 });
  } catch (error) {
    return apiErrorResponse("TASK_CATEGORY_CREATE_FAILED", "Không thể tạo danh mục đầu việc", 500, error);
  }
}
