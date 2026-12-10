import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { apiErrorResponse, parsePagination } from "@/lib/api-error";

const PROGRAM_TIERS = ["COMMUNITY", "PRO", "ELITE", "COACHING", "ONBOARDING"] as const;

const createTemplateSchema = z.object({
  name: z.string().min(2),
  tier: z.enum(PROGRAM_TIERS),
  durationPreset: z.enum(["W4", "W8", "M3", "M6", "M12"]),
  maxSessionsPerWeek: z.number().int().min(1).max(7).default(2),
  minHoursBetweenSessions: z.number().int().min(0).max(168).default(24),
  freeRescheduleLimit: z.number().int().min(0).max(10).default(2),
  autoCohortTiers: z.array(z.enum(PROGRAM_TIERS)).default([]),
  sessions: z
    .array(
      z.object({
        sequenceOrder: z.number().int().min(1),
        title: z.string().min(2),
        sessionMode: z.enum(["ONE_ON_ONE", "GROUP_RECURRING"]),
        taskIds: z.array(z.string()).min(1),
        executionType: z.enum(["SEQUENTIAL", "PARALLEL"]).default("SEQUENTIAL"),
      })
    )
    .min(1),
});

export async function GET(req: Request) {
  try {
    const { limit, offset } = parsePagination(new URL(req.url).searchParams);
    const [templates, total] = await Promise.all([
      prisma.programTemplate.findMany({
        include: {
          templateSessions: {
            orderBy: { sequenceOrder: "asc" },
          },
        },
        orderBy: { createdAt: "desc" },
        take: limit,
        skip: offset,
      }),
      prisma.programTemplate.count(),
    ]);
    return NextResponse.json({ templates, pagination: { limit, offset, total } });
  } catch (error) {
    return apiErrorResponse(
      "TEMPLATES_LIST_FAILED",
      "Không thể tải danh sách Program Templates",
      500,
      error
    );
  }
}

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const parsed = createTemplateSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Dữ liệu Program Template không hợp lệ", issues: parsed.error.issues },
        { status: 400 }
      );
    }

    const { sessions, ...templateData } = parsed.data;
    const template = await prisma.programTemplate.create({
      data: {
        ...templateData,
        templateSessions: {
          create: sessions,
        },
      },
      include: {
        templateSessions: { orderBy: { sequenceOrder: "asc" } },
      },
    });

    return NextResponse.json({ template }, { status: 201 });
  } catch (error) {
    return NextResponse.json(
      { error: "Không thể tạo Program Template", detail: String(error) },
      { status: 500 }
    );
  }
}
