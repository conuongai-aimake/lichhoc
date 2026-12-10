import { NextResponse } from "next/server";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { apiErrorResponse, parsePagination } from "@/lib/api-error";
import { normalizeUserRoles, pickPrimaryRole, type SessionRole } from "@/lib/session";

const ROLE_ENUM = z.enum(["ADMIN", "OPERATOR", "STAFF", "STUDENT"]);

const createUserSchema = z.object({
  email: z.string().email(),
  fullName: z.string().min(2),
  phoneZalo: z.string().optional().default(""),
  role: ROLE_ENUM.optional(),
  roles: z.array(ROLE_ENUM).min(1).optional(),
  status: z.enum(["ACTIVE", "ON_LEAVE", "INACTIVE"]).optional().default("ACTIVE"),
  permissions: z
    .object({
      canManageTemplates: z.boolean().optional(),
      canApproveRescheduleFee: z.boolean().optional(),
      canViewReportsOnly: z.boolean().optional(),
    })
    .optional()
    .default({}),
  capableTaskIds: z.array(z.string()).optional(),
  weeklyHoursQuota: z.number().int().min(1).max(80).optional().default(40),
  actorId: z.string().optional(),
});

/**
 * SRS v1.1 Mục 1: Quản trị Con người & Danh mục Người dùng (3 nhóm: Admin/Operator, Staff, Student).
 */
export async function GET(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    const group = searchParams.get("group"); // admin_operator | staff | student
    const { limit, offset } = parsePagination(searchParams);

    const allUsers = await prisma.user.findMany({
      include: {
        staffProfile: true,
        enrollments: {
          include: {
            template: { select: { name: true, tier: true, freeRescheduleLimit: true } },
          },
          orderBy: { createdAt: "desc" },
        },
      },
      orderBy: { createdAt: "desc" },
    });

    const normalized = allUsers.map((u) => {
      const roles = normalizeUserRoles(u.role as SessionRole, u.roles, u.email);
      return { ...u, normalizedRoles: roles };
    });

    const filtered = normalized.filter((u) => {
      if (group === "admin_operator") {
        return u.normalizedRoles.includes("ADMIN") || u.normalizedRoles.includes("OPERATOR");
      }
      if (group === "staff") {
        return u.normalizedRoles.includes("STAFF") || Boolean(u.staffProfile);
      }
      if (group === "student") {
        return u.normalizedRoles.includes("STUDENT");
      }
      return true;
    });

    const total = filtered.length;
    const users = filtered.slice(offset, offset + limit);

    return NextResponse.json({
      users: users.map((u) => ({
        id: u.id,
        email: u.email,
        fullName: u.fullName,
        phoneZalo: u.phoneZalo,
        role: u.role,
        roles: u.normalizedRoles,
        permissions: u.permissions ?? {},
        bookingLocked: u.bookingLocked,
        feeBalanceVnd: u.feeBalanceVnd,
        timezone: u.timezone,
        status: u.status,
        createdAt: u.createdAt,
        staffProfile: u.staffProfile,
        enrollments: u.enrollments.map((e) => ({
          id: e.id,
          magicToken: e.magicToken,
          templateName: e.template.name,
          tier: e.template.tier,
          rescheduleUsedCount: e.rescheduleUsedCount,
          freeRescheduleLimit: e.template.freeRescheduleLimit,
          status: e.status,
        })),
      })),
      pagination: { limit, offset, total },
    });
  } catch (error) {
    return apiErrorResponse("USERS_LIST_FAILED", "Không thể tải danh mục người dùng", 500, error);
  }
}

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const parsed = createUserSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { code: "VALIDATION_ERROR", error: "Dữ liệu người dùng không hợp lệ", issues: parsed.error.issues },
        { status: 400 }
      );
    }

    const d = parsed.data;
    const rolesList: SessionRole[] =
      d.roles && d.roles.length > 0
        ? Array.from(new Set(d.roles))
        : [d.role ?? "STAFF"];
    const primaryRole = pickPrimaryRole(rolesList);
    const isStaff = rolesList.includes("STAFF");

    const user = await prisma.user.create({
      data: {
        email: d.email.toLowerCase(),
        fullName: d.fullName,
        phoneZalo: d.phoneZalo,
        role: primaryRole,
        roles: rolesList as Prisma.InputJsonValue,
        status: d.status,
        permissions: d.permissions as Prisma.InputJsonValue,
        ...(isStaff
          ? {
              staffProfile: {
                create: {
                  capableTaskIds: (d.capableTaskIds ?? []) as Prisma.InputJsonValue,
                  weeklyHoursQuota: d.weeklyHoursQuota,
                  weeklyWorkingHours: {
                    "1": [{ start: "08:30", end: "21:00" }],
                    "2": [{ start: "08:30", end: "21:00" }],
                    "3": [{ start: "08:30", end: "21:00" }],
                    "4": [{ start: "08:30", end: "21:00" }],
                    "5": [{ start: "08:30", end: "21:00" }],
                  },
                  mandatoryRestBlocks: [],
                },
              },
            }
          : {}),
      },
      include: { staffProfile: true },
    });

    await prisma.auditLog.create({
      data: {
        actorId: d.actorId ?? null,
        action: "USER_CREATED",
        targetType: "User",
        targetId: user.id,
        details: { email: user.email, role: user.role },
      },
    });

    return NextResponse.json({ user }, { status: 201 });
  } catch (error) {
    return apiErrorResponse("USER_CREATE_FAILED", "Không thể tạo người dùng (có thể email đã tồn tại)", 400, error);
  }
}
