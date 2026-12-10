import { NextResponse } from "next/server";
import type { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { apiErrorResponse, parsePagination } from "@/lib/api-error";

const createTaskSchema = z.object({
  name: z.string().min(2),
  category: z.string().trim().min(1).max(80).optional().default("Chung"),
  description: z.string().optional().default(""),
  durationMinutes: z.number().int().min(15).max(300),
  bufferMinutes: z.number().int().min(0).max(60).default(10),
  requiredSkillTags: z.array(z.string()).default([]),
});

export async function GET(req: Request) {
  try {
    const searchParams = new URL(req.url).searchParams;
    const { limit, offset } = parsePagination(searchParams);
    const category = (searchParams.get("category") ?? "").trim();
    const search = (searchParams.get("search") ?? "").trim();

    const where: Prisma.TaskLibraryWhereInput = {};
    if (category) where.category = category;
    if (search) {
      where.OR = [
        { name: { contains: search } },
        { description: { contains: search } },
        { category: { contains: search } },
      ];
    }

    const [tasks, total] = await Promise.all([
      prisma.taskLibrary.findMany({
        where,
        orderBy: [{ category: "asc" }, { createdAt: "desc" }],
        take: limit,
        skip: offset,
      }),
      prisma.taskLibrary.count({ where }),
    ]);
    return NextResponse.json({ tasks, pagination: { limit, offset, total } });
  } catch (error) {
    return apiErrorResponse("TASKS_LIST_FAILED", "Không thể tải kho đầu việc", 500, error);
  }
}

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const parsed = createTaskSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Dữ liệu không hợp lệ", issues: parsed.error.issues },
        { status: 400 }
      );
    }

    const catName = parsed.data.category || "Chung";
    await prisma.taskCategory.upsert({
      where: { name: catName },
      update: {},
      create: { name: catName, description: "" },
    });

    const task = await prisma.taskLibrary.create({
      data: { ...parsed.data, category: catName },
    });
    return NextResponse.json({ task }, { status: 201 });
  } catch (error) {
    return apiErrorResponse("TASK_CREATE_FAILED", "Không thể tạo đầu việc", 500, error);
  }
}
