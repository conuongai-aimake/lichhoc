import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { apiErrorResponse, parsePagination } from "@/lib/api-error";
import { syncWorkEventToSharedCalendar } from "@/lib/google-calendar";
import { SESSION_COOKIE_NAME, userHasRole, verifySessionToken } from "@/lib/session";

const createEventSchema = z
  .object({
    staffId: z.string().min(1),
    title: z.string().min(2),
    description: z.string().optional().default(""),
    sourceModule: z
      .enum([
        "COACHING",
        "INTERNAL_MEETING",
        "OPERATIONS",
        "SALES_CONSULTATION",
        "CONTENT_MARKETING",
        "PERSONAL_LEAVE",
        "GOOGLE_CALENDAR",
        "OTHER_MODULE",
      ])
      .default("OTHER_MODULE"),
    eventType: z
      .enum(["BLOCK_BOOKING", "WORK_TASK", "MEETING", "LEAVE", "EXTERNAL_BUSY"])
      .default("BLOCK_BOOKING"),
    blocksBooking: z.boolean().default(true),
    countsTowardHealthRule: z.boolean().default(true),
    startTimeUtc: z.string().datetime(),
    endTimeUtc: z.string().datetime(),
    externalRefId: z.string().optional().nullable(),
    metadata: z.record(z.unknown()).optional().default({}),
    createdById: z.string().optional().nullable(),
  })
  .refine((d) => new Date(d.endTimeUtc).getTime() > new Date(d.startTimeUtc).getTime(), {
    message: "Thời gian kết thúc phải sau thời gian bắt đầu",
    path: ["endTimeUtc"],
  });

/**
 * GET /api/staff/events
 * Truy vấn lịch sự kiện & công việc đa phân hệ của nhân sự (lọc theo staffId, sourceModule, khoảng thời gian).
 */
export async function GET(req: NextRequest) {
  try {
    const token = req.cookies.get(SESSION_COOKIE_NAME)?.value;
    const actor = await verifySessionToken(token);
    if (!actor) {
      return NextResponse.json({ code: "UNAUTHORIZED", error: "Vui lòng đăng nhập." }, { status: 401 });
    }

    const isAdmin = userHasRole(actor, "ADMIN");
    const searchParams = req.nextUrl.searchParams;
    const requestedStaffId = searchParams.get("staffId");
    if (!isAdmin && requestedStaffId && requestedStaffId !== actor.userId) {
      return NextResponse.json(
        { code: "FORBIDDEN", error: "Bạn chỉ có quyền xem lịch sự kiện của chính mình." },
        { status: 403 }
      );
    }
    const staffId = isAdmin ? requestedStaffId : actor.userId;
    const sourceModule = searchParams.get("sourceModule");
    const includeCancelled = searchParams.get("includeCancelled") === "true";
    const { limit, offset } = parsePagination(searchParams);

    const where = {
      ...(staffId ? { staffId } : {}),
      ...(sourceModule ? { sourceModule: sourceModule as never } : {}),
      ...(includeCancelled ? {} : { status: { not: "CANCELLED" as const } }),
    };

    const [events, total] = await Promise.all([
      prisma.staffScheduleEvent.findMany({
        where,
        include: {
          staff: { select: { id: true, fullName: true, email: true } },
        },
        orderBy: { startTimeUtc: "asc" },
        take: limit,
        skip: offset,
      }),
      prisma.staffScheduleEvent.count({ where }),
    ]);

    return NextResponse.json({ events, pagination: { limit, offset, total } });
  } catch (error) {
    return apiErrorResponse(
      "STAFF_EVENTS_LIST_FAILED",
      "Không thể tải danh sách lịch sự kiện nhân sự",
      500,
      error
    );
  }
}

/**
 * POST /api/staff/events
 * Thêm lịch sự kiện / công việc từ phân hệ khác để loại trừ khung giờ booking và quản lý công việc đa phân hệ.
 */
export async function POST(req: NextRequest) {
  try {
    const token = req.cookies.get(SESSION_COOKIE_NAME)?.value;
    const actor = await verifySessionToken(token);
    if (!actor) {
      return NextResponse.json({ code: "UNAUTHORIZED", error: "Vui lòng đăng nhập." }, { status: 401 });
    }

    const body = await req.json();
    const parsed = createEventSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Dữ liệu lịch sự kiện không hợp lệ", issues: parsed.error.issues },
        { status: 400 }
      );
    }

    const data = parsed.data;
    if (!userHasRole(actor, "ADMIN") && data.staffId !== actor.userId) {
      return NextResponse.json(
        { code: "FORBIDDEN", error: "Bạn chỉ có quyền thêm sự kiện cho chính mình." },
        { status: 403 }
      );
    }
    const event = await prisma.staffScheduleEvent.create({
      data: {
        staffId: data.staffId,
        title: data.title,
        description: data.description,
        sourceModule: data.sourceModule,
        eventType: data.eventType,
        blocksBooking: data.blocksBooking,
        countsTowardHealthRule: data.countsTowardHealthRule,
        startTimeUtc: new Date(data.startTimeUtc),
        endTimeUtc: new Date(data.endTimeUtc),
        externalRefId: data.externalRefId ?? null,
        metadata: data.metadata as Prisma.InputJsonValue,
        createdById: data.createdById ?? null,
      },
      include: {
        staff: { select: { id: true, fullName: true, email: true } },
      },
    });

    // Đồng bộ công việc / lịch sự kiện mới lên Lịch chung "Freedom – Lịch chung" (idempotent theo sourceKey)
    const sharedCal = await syncWorkEventToSharedCalendar({
      sourceKey: `staffevt:${event.id}`,
      title: `${event.title} — ${event.staff.fullName}`,
      category: "STAFF_WORK",
      startTimeUtc: event.startTimeUtc,
      endTimeUtc: event.endTimeUtc,
      attendeeEmails: [event.staff.email],
      descriptionLines: [
        `Phân hệ nguồn: ${event.sourceModule}`,
        `Nhân sự: ${event.staff.fullName} (${event.staff.email})`,
        event.externalRefId ? `Mã liên kết: ${event.externalRefId}` : "Không có mã liên kết ngoài",
        event.description || "Công việc/sự kiện nhân sự",
      ],
    });

    await prisma.staffScheduleEvent.update({
      where: { id: event.id },
      data: {
        metadata: {
          ...((event.metadata as Record<string, unknown>) ?? {}),
          sharedCalendarEventId: sharedCal.eventId,
          sharedCalendarSynced: sharedCal.synced,
        } as Prisma.InputJsonValue,
      },
    });

    return NextResponse.json({ event, sharedCalendar: sharedCal }, { status: 201 });
  } catch (error) {
    return NextResponse.json(
      { error: "Không thể tạo lịch sự kiện nhân sự", detail: String(error) },
      { status: 500 }
    );
  }
}
