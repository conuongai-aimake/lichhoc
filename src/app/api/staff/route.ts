import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { apiErrorResponse, parsePagination } from "@/lib/api-error";
import { SESSION_COOKIE_NAME, userHasRole, verifySessionToken } from "@/lib/session";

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

/**
 * Danh sách Giảng viên / Staff:
 * - Quản trị viên (ADMIN): được xem và chọn tất cả nhân sự (`canSelectAll: true`).
 * - Giảng viên / Staff (không có quyền ADMIN): chỉ được thấy đúng hồ sơ của chính mình (`canSelectAll: false`).
 */
export async function GET(req: NextRequest) {
  try {
    const token = req.cookies.get(SESSION_COOKIE_NAME)?.value;
    const actor = await verifySessionToken(token);
    if (!actor) {
      return NextResponse.json(
        { code: "UNAUTHORIZED", error: "Vui lòng đăng nhập." },
        { status: 401 }
      );
    }

    const isAdmin = userHasRole(actor, "ADMIN");
    const { limit, offset } = parsePagination(req.nextUrl.searchParams);
    const where = isAdmin
      ? { OR: [{ role: "STAFF" as const }, { staffProfile: { isNot: null } }] }
      : { id: actor.userId };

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

    return NextResponse.json({
      staff,
      canSelectAll: isAdmin,
      currentUserId: actor.userId,
      pagination: { limit, offset, total },
    });
  } catch (error) {
    return apiErrorResponse("STAFF_LIST_FAILED", "Không thể tải danh sách nhân sự", 500, error);
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const token = req.cookies.get(SESSION_COOKIE_NAME)?.value;
    const actor = await verifySessionToken(token);
    if (!actor) {
      return NextResponse.json(
        { code: "UNAUTHORIZED", error: "Vui lòng đăng nhập." },
        { status: 401 }
      );
    }

    const body = await req.json();
    const parsed = updateStaffProfileSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Dữ liệu hồ sơ nhân sự không hợp lệ", issues: parsed.error.issues },
        { status: 400 }
      );
    }

    const { userId, ...rest } = parsed.data;
    if (!userHasRole(actor, "ADMIN") && actor.userId !== userId) {
      return NextResponse.json(
        { code: "FORBIDDEN", error: "Bạn chỉ có quyền cập nhật hồ sơ của chính mình." },
        { status: 403 }
      );
    }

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
    return apiErrorResponse("STAFF_PROFILE_UPDATE_FAILED", "Không thể cập nhật hồ sơ nhân sự", 500, error);
  }
}
