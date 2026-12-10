import { NextResponse, type NextRequest } from "next/server";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { apiErrorResponse } from "@/lib/api-error";
import { getDb } from "@/lib/db";
import { SESSION_COOKIE_NAME, userHasAnyRole, verifySessionToken } from "@/lib/session";

const hhmmRegex = /^([01]\d|2[0-3]):[0-5]\d$/;

const workingHoursSchema = z.object({
  staffId: z.string().min(1),
  weeklyWorkingHours: z
    .record(
      z.string(),
      z.array(
        z.object({
          start: z.string().regex(hhmmRegex),
          end: z.string().regex(hhmmRegex),
        })
      )
    )
    .optional(),
  mandatoryRestBlocks: z
    .array(
      z.object({
        dayOfWeek: z.number().int().min(0).max(6),
        start: z.string().regex(hhmmRegex),
        end: z.string().regex(hhmmRegex),
        reason: z.string().max(120).optional(),
      })
    )
    .optional(),
});

/**
 * SRS FR-02 & SRS v1.1: Cập nhật khung giờ làm việc chuẩn trong tuần và khung giờ không làm việc / nghỉ bắt buộc mặc định của Giảng viên.
 * Cho phép Giảng viên tự cấu hình cho chính mình, hoặc Admin/Operator cấu hình hộ.
 */
export async function PUT(req: NextRequest) {
  try {
    const token = req.cookies.get(SESSION_COOKIE_NAME)?.value;
    const actor = await verifySessionToken(token);
    if (!actor || !userHasAnyRole(actor, ["ADMIN", "OPERATOR", "STAFF"])) {
      return NextResponse.json(
        { code: "UNAUTHORIZED", error: "Vui lòng đăng nhập tài khoản nội bộ để cấu hình giờ làm việc." },
        { status: 401 }
      );
    }

    const body = await req.json();
    const parsed = workingHoursSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { code: "INVALID_INPUT", error: "Khung giờ không hợp lệ (định dạng HH:mm).", issues: parsed.error.issues },
        { status: 400 }
      );
    }

    const { staffId, weeklyWorkingHours, mandatoryRestBlocks } = parsed.data;
    const isAdminOrOp = userHasAnyRole(actor, ["ADMIN", "OPERATOR"]);
    if (!isAdminOrOp && actor.userId !== staffId) {
      return NextResponse.json(
        { code: "FORBIDDEN", error: "Bạn chỉ có thể cấu hình khung giờ làm việc cho chính mình." },
        { status: 403 }
      );
    }

    const prisma = getDb();
    const profile = await prisma.staffProfile.upsert({
      where: { userId: staffId },
      update: {
        ...(weeklyWorkingHours !== undefined
          ? { weeklyWorkingHours: weeklyWorkingHours as Prisma.InputJsonValue }
          : {}),
        ...(mandatoryRestBlocks !== undefined
          ? { mandatoryRestBlocks: mandatoryRestBlocks as Prisma.InputJsonValue }
          : {}),
      },
      create: {
        userId: staffId,
        weeklyWorkingHours: (weeklyWorkingHours ?? {}) as Prisma.InputJsonValue,
        mandatoryRestBlocks: (mandatoryRestBlocks ?? []) as Prisma.InputJsonValue,
      },
    });

    await prisma.auditLog.create({
      data: {
        actorId: actor.userId,
        action: "STAFF_WORKING_HOURS_UPDATED",
        targetType: "StaffProfile",
        targetId: staffId,
        details: {
          restBlockCount: mandatoryRestBlocks?.length ?? 0,
        },
      },
    });

    return NextResponse.json({ updated: true, profile });
  } catch (error) {
    return apiErrorResponse(
      "STAFF_WORKING_HOURS_UPDATE_FAILED",
      "Không thể lưu khung giờ làm việc & giờ nghỉ mặc định.",
      500,
      error
    );
  }
}
