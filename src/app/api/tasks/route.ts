import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";

const createTaskSchema = z.object({
  name: z.string().min(2),
  description: z.string().optional().default(""),
  durationMinutes: z.number().int().min(15).max(300),
  bufferMinutes: z.number().int().min(0).max(60).default(10),
  requiredSkillTags: z.array(z.string()).default([]),
});

export async function GET() {
  try {
    const tasks = await prisma.taskLibrary.findMany({
      orderBy: { createdAt: "desc" },
    });
    return NextResponse.json({ tasks });
  } catch (error) {
    return NextResponse.json(
      { error: "Không thể tải kho đầu việc", detail: String(error) },
      { status: 500 }
    );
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

    const task = await prisma.taskLibrary.create({
      data: parsed.data,
    });
    return NextResponse.json({ task }, { status: 201 });
  } catch (error) {
    return NextResponse.json(
      { error: "Không thể tạo đầu việc", detail: String(error) },
      { status: 500 }
    );
  }
}
