import { NextResponse, type NextRequest } from "next/server";
import type { Prisma } from "@prisma/client";
import { apiErrorResponse, parsePagination } from "@/lib/api-error";
import { getDb } from "@/lib/db";
import { getReminderChannelsStatus } from "@/lib/reminders";

export async function GET(req: NextRequest) {
  try {
    const prisma = getDb();
    const { limit, offset } = parsePagination(req.nextUrl.searchParams);
    const typeFilter = req.nextUrl.searchParams.get("type");
    const statusFilter = req.nextUrl.searchParams.get("status");

    const where: Prisma.ReminderLogWhereInput = {};
    if (typeFilter === "SESSION_30M_BEFORE" || typeFilter === "PENDING_CONFIRMATION_2H") {
      where.reminderType = typeFilter;
    }
    if (statusFilter === "SENT" || statusFilter === "FAILED" || statusFilter === "SKIPPED") {
      where.status = statusFilter;
    }

    const now = new Date();
    const twoHoursAgo = new Date(now.getTime() - 2 * 60 * 60 * 1000);
    const twoHoursAhead = new Date(now.getTime() + 2 * 60 * 60 * 1000);
    const sevenDaysAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);

    const [logs, total, overduePendingCount, upcoming2hCount, sent7dCount, failed7dCount] =
      await Promise.all([
        prisma.reminderLog.findMany({
          where,
          include: {
            bookedSession: {
              select: {
                id: true,
                title: true,
                startTimeUtc: true,
                endTimeUtc: true,
                attendanceStatus: true,
              },
            },
          },
          orderBy: { sentAtUtc: "desc" },
          take: limit,
          skip: offset,
        }),
        prisma.reminderLog.count({ where }),
        prisma.bookedSession.count({
          where: {
            attendanceStatus: { in: ["PENDING", "PENDING_CONFIRMATION"] },
            endTimeUtc: { lt: twoHoursAgo },
          },
        }),
        prisma.bookedSession.count({
          where: {
            attendanceStatus: "PENDING",
            startTimeUtc: { gte: now, lte: twoHoursAhead },
          },
        }),
        prisma.reminderLog.count({
          where: { status: "SENT", sentAtUtc: { gte: sevenDaysAgo } },
        }),
        prisma.reminderLog.count({
          where: { status: "FAILED", sentAtUtc: { gte: sevenDaysAgo } },
        }),
      ]);

    return NextResponse.json({
      logs,
      pagination: { total, limit, offset },
      channels: getReminderChannelsStatus(),
      stats: {
        overduePendingCount,
        upcoming2hCount,
        sent7dCount,
        failed7dCount,
      },
    });
  } catch (error) {
    return apiErrorResponse("REMINDERS_FETCH_FAILED", "Không thể tải nhật ký nhắc lịch.", 500, error);
  }
}
