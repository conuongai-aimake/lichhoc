import { NextResponse } from "next/server";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { apiErrorResponse, parsePagination } from "@/lib/api-error";

const createUserSchema = z.object({
  email: z.string().email(),
  fullName: z.string().min(2),
  phoneZalo: z.string().optional().default(""),
  role: z.enum(["ADMIN", "OPERATOR", "STAFF", "STUDENT"]),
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

    const roleFilter =
      group === "admin_operator"
        ? { in: ["ADMIN" as const, "OPERATOR" as const] }
        : group === "staff"
        ? "STAFF" as const
        : group === "student"
        ? "STUDENT" as const
        : undefined;

    const where = roleFilter ? { role: roleFilter } : {};

    const [users, total] = await Promise.all([
      prisma.user.findMany({
        where,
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
        take: limit,
        skip: offset,
      }),
      prisma.user.count({ where }),
    ]);

    return NextResponse.json({
      users: users.map((u) => ({
        id: u.id,
        email: u.email,
        fullName: u.fullName,
        phoneZalo: u.phoneZalo,
        role: u.role,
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
    const user = await prisma.user.create({
      data: {
        email: d.email.toLowerCase(),
        fullName: d.fullName,
        phoneZalo: d.phoneZalo,
        role: d.role,
        status: d.status,
        permissions: d.permissions as Prisma.InputJsonValue,
        ...(d.role === "STAFF"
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
