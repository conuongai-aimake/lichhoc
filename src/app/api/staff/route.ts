import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { apiErrorResponse, parsePagination } from "@/lib/api-error";

const updateStaffProfileSchema = z.object({
  userId: z.string().min(1),
  capableTaskIds: z.array(z.string()).optional(),
  weeklyWorkingHours: z
    .record(z.array(z.object({ start: z.string(), end: z.string() })))
    .optional(),
  mandatoryRestBlocks: z
    .array(
      z.object({
        dayOfWeek: z.number().int().min(0).max(6),
        start: z.string(),
        end: z.string(),
        reason: z.string().optional(),
      })
    )
    .optional(),
  calendarSyncChannelId: z.string().optional(),
});

export async function GET(req: Request) {
  try {
    const { limit, offset } = parsePagination(new URL(req.url).searchParams);
    const where = { OR: [{ role: "STAFF" as const }, { staffProfile: { isNot: null } }] };
    const [staff, total] = await Promise.all([
      prisma.user.findMany({
        where,
        include: { staffProfile: true },
        orderBy: { fullName: "asc" },
        take: limit,
        skip: offset,
      }),
      prisma.user.count({ where }),
    ]);
    return NextResponse.json({ staff, pagination: { limit, offset, total } });
  } catch (error) {
    return apiErrorResponse("STAFF_LIST_FAILED", "Không thể tải danh sách nhân sự", 500, error);
  }
}

export async function PATCH(req: Request) {
  try {
    const body = await req.json();
    const parsed = updateStaffProfileSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Dữ liệu hồ sơ nhân sự không hợp lệ", issues: parsed.error.issues },
        { status: 400 }
      );
    }

    const { userId, ...rest } = parsed.data;
    const profile = await prisma.staffProfile.upsert({
      where: { userId },
      update: rest,
      create: {
        userId,
        capableTaskIds: rest.capableTaskIds ?? [],
        weeklyWorkingHours: rest.weeklyWorkingHours ?? {},
        mandatoryRestBlocks: rest.mandatoryRestBlocks ?? [],
        calendarSyncChannelId: rest.calendarSyncChannelId ?? null,
      },
    });

    return NextResponse.json({ profile });
  } catch (error) {
    return NextResponse.json(
      { error: "Không thể cập nhật hồ sơ nhân sự", detail: String(error) },
      { status: 500 }
    );
  }
}
