import { NextResponse, type NextRequest } from "next/server";
import type { Prisma } from "@prisma/client";
import { apiErrorResponse, parsePagination } from "@/lib/api-error";
import { getDb } from "@/lib/db";

/**
 * Danh sách toàn bộ lịch đã lên của học viên (có phân trang & bộ lọc) cho Quản trị viên, CSKH & Giảng viên/Staff.
 */
export async function GET(req: NextRequest) {
  try {
    const prisma = getDb();
    const { limit, offset } = parsePagination(req.nextUrl.searchParams);
    const search = (req.nextUrl.searchParams.get("search") ?? "").trim().toLowerCase();
    const staffId = (req.nextUrl.searchParams.get("staffId") ?? "").trim();
    const status = (req.nextUrl.searchParams.get("status") ?? "").trim();
    const includeRescheduled = req.nextUrl.searchParams.get("includeRescheduled") === "true";

    const where: Prisma.BookedSessionWhereInput = {
      startTimeUtc: { not: null },
      endTimeUtc: { not: null },
    };

    if (
      status === "PENDING" ||
      status === "PENDING_CONFIRMATION" ||
      status === "COMPLETED" ||
      status === "NO_SHOW" ||
      status === "RESCHEDULED"
    ) {
      where.attendanceStatus = status;
    } else if (!includeRescheduled) {
      where.attendanceStatus = { not: "RESCHEDULED" };
    }

    if (staffId) {
      where.assignments = { some: { staffId } };
    }

    if (search) {
      where.OR = [
        { title: { contains: search } },
        { enrollment: { student: { fullName: { contains: search } } } },
        { enrollment: { student: { email: { contains: search } } } },
        { enrollment: { template: { name: { contains: search } } } },
      ];
    }

    const [sessions, total, staffOptions, zoomOptions] = await Promise.all([
      prisma.bookedSession.findMany({
        where,
        include: {
          zoom: { select: { id: true, label: true, meetingUrl: true, passcode: true } },
          enrollment: {
            select: {
              id: true,
              startDate: true,
              endDate: true,
              magicToken: true,
              rescheduleUsedCount: true,
              student: { select: { id: true, fullName: true, email: true, phoneZalo: true } },
              template: {
                select: {
                  id: true,
                  name: true,
                  tier: true,
                  maxSessionsPerWeek: true,
                  minHoursBetweenSessions: true,
                  freeRescheduleLimit: true,
                },
              },
              bookedSessions: {
                where: { attendanceStatus: { not: "RESCHEDULED" } },
                select: {
                  id: true,
                  sequenceOrder: true,
                  title: true,
                  sessionMode: true,
                  startTimeUtc: true,
                  endTimeUtc: true,
                },
                orderBy: { sequenceOrder: "asc" },
              },
            },
          },
          assignments: {
            include: {
              staff: { select: { id: true, fullName: true, email: true } },
              task: { select: { id: true, name: true, durationMinutes: true } },
            },
            orderBy: { startTimeUtc: "asc" },
          },
        },
        orderBy: [{ startTimeUtc: "asc" }, { sequenceOrder: "asc" }],
        take: limit,
        skip: offset,
      }),
      prisma.bookedSession.count({ where }),
      prisma.user.findMany({
        where: {
          status: "ACTIVE",
          OR: [{ role: "STAFF" }, { staffProfile: { isNot: null } }],
        },
        select: { id: true, fullName: true, email: true },
        orderBy: { fullName: "asc" },
      }),
      prisma.zoomPool.findMany({
        where: { status: "ACTIVE" },
        select: { id: true, label: true, capacityTier: true },
        orderBy: { label: "asc" },
      }),
    ]);

    return NextResponse.json({
      sessions,
      pagination: { total, limit, offset },
      staffOptions,
      zoomOptions,
    });
  } catch (error) {
    return apiErrorResponse("BOOKED_SESSIONS_LIST_FAILED", "Không thể tải danh sách lịch học viên.", 500, error);
  }
}
