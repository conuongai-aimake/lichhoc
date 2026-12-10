import { NextResponse } from "next/server";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { apiErrorResponse } from "@/lib/api-error";
import { pickPrimaryRole, type SessionRole } from "@/lib/session";

const ROLE_ENUM = z.enum(["ADMIN", "OPERATOR", "STAFF", "STUDENT"]);

const patchUserSchema = z.object({
  fullName: z.string().min(2).optional(),
  phoneZalo: z.string().optional(),
  role: ROLE_ENUM.optional(),
  roles: z.array(ROLE_ENUM).min(1).optional(),
  status: z.enum(["ACTIVE", "ON_LEAVE", "INACTIVE", "ARCHIVED"]).optional(),
  bookingLocked: z.boolean().optional(),
  feeBalanceVnd: z.number().int().min(0).optional(),
  permissions: z.record(z.boolean()).optional(),
  capableTaskIds: z.array(z.string()).optional(),
  weeklyHoursQuota: z.number().int().min(1).max(80).optional(),
  calendarConnectionStatus: z.enum(["CONNECTED", "DISCONNECTED"]).optional(),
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
  actorId: z.string().optional(),
});

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const body = await req.json();
    const parsed = patchUserSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { code: "VALIDATION_ERROR", error: "Dữ liệu cập nhật người dùng không hợp lệ", issues: parsed.error.issues },
        { status: 400 }
      );
    }

    const {
      capableTaskIds,
      weeklyHoursQuota,
      calendarConnectionStatus,
      mandatoryRestBlocks,
      actorId,
      permissions,
      roles,
      ...userFields
    } = parsed.data;

    const normalizedRoles = roles ? Array.from(new Set(roles)) as SessionRole[] : undefined;

    const user = await prisma.user.update({
      where: { id },
      data: {
        ...userFields,
        ...(normalizedRoles
          ? {
              role: pickPrimaryRole(normalizedRoles),
              roles: normalizedRoles as Prisma.InputJsonValue,
            }
          : {}),
        ...(permissions ? { permissions: permissions as Prisma.InputJsonValue } : {}),
      },
    });

    const shouldEnsureStaffProfile =
      (normalizedRoles && normalizedRoles.includes("STAFF")) ||
      capableTaskIds !== undefined ||
      weeklyHoursQuota !== undefined ||
      calendarConnectionStatus !== undefined ||
      mandatoryRestBlocks !== undefined;

    if (shouldEnsureStaffProfile) {
      await prisma.staffProfile.upsert({
        where: { userId: id },
        update: {
          ...(capableTaskIds !== undefined ? { capableTaskIds: capableTaskIds as Prisma.InputJsonValue } : {}),
          ...(weeklyHoursQuota !== undefined ? { weeklyHoursQuota } : {}),
          ...(calendarConnectionStatus !== undefined ? { calendarConnectionStatus } : {}),
          ...(mandatoryRestBlocks !== undefined
            ? { mandatoryRestBlocks: mandatoryRestBlocks as Prisma.InputJsonValue }
            : {}),
        },
        create: {
          userId: id,
          capableTaskIds: (capableTaskIds ?? []) as Prisma.InputJsonValue,
          weeklyHoursQuota: weeklyHoursQuota ?? 40,
          calendarConnectionStatus: calendarConnectionStatus ?? "CONNECTED",
          mandatoryRestBlocks: (mandatoryRestBlocks ?? []) as Prisma.InputJsonValue,
        },
      });
    }

    await prisma.auditLog.create({
      data: {
        actorId: actorId ?? null,
        action: "USER_UPDATED",
        targetType: "User",
        targetId: id,
        details: { changedFields: Object.keys(parsed.data) },
      },
    });

    return NextResponse.json({ user });
  } catch (error) {
    return apiErrorResponse("USER_UPDATE_FAILED", "Không thể cập nhật thông tin người dùng", 500, error);
  }
}

export async function DELETE(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const user = await prisma.user.update({
      where: { id },
      data: { status: "INACTIVE", bookingLocked: true },
    });

    await prisma.auditLog.create({
      data: {
        action: "USER_DEACTIVATED",
        targetType: "User",
        targetId: id,
        details: { email: user.email },
      },
    });

    return NextResponse.json({ deactivated: true, id });
  } catch (error) {
    return apiErrorResponse("USER_DEACTIVATE_FAILED", "Không thể vô hiệu hóa tài khoản", 500, error);
  }
}
