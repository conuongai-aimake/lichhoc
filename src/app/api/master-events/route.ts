import { NextResponse } from "next/server";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { syncWorkEventToSharedCalendar } from "@/lib/google-calendar";
import { apiErrorResponse, parsePagination } from "@/lib/api-error";

const createMasterEventSchema = z.object({
  title: z.string().min(2),
  eventType: z.enum(["GROUP_RECURRING", "COHORT_EVENT"]),
  allowedTiers: z.array(z.enum(["COMMUNITY", "PRO", "ELITE", "COACHING", "ONBOARDING"])).min(1),
  startTimeUtc: z.string().datetime(),
  endTimeUtc: z.string().datetime(),
  taskIds: z.array(z.string()).default([]),
  trainerIds: z.array(z.string()).default([]),
  zoomId: z.string().optional(),
  maxCapacity: z.number().int().min(1).max(1000).default(30),
});

export async function GET(req: Request) {
  try {
    const { limit, offset } = parsePagination(new URL(req.url).searchParams);
    const [events, total, allTasks, allStaff] = await Promise.all([
      prisma.masterEvent.findMany({
        include: {
          zoom: {
            select: { id: true, label: true, meetingUrl: true, capacityTier: true },
          },
          _count: {
            select: { bookedSessions: true },
          },
        },
        orderBy: { startTimeUtc: "asc" },
        take: limit,
        skip: offset,
      }),
      prisma.masterEvent.count(),
      prisma.taskLibrary.findMany({ select: { id: true, name: true, durationMinutes: true } }),
      prisma.user.findMany({
        where: { OR: [{ role: "STAFF" }, { staffProfile: { isNot: null } }] },
        select: { id: true, fullName: true },
      }),
    ]);

    const taskMap = new Map(allTasks.map((t) => [t.id, t]));
    const staffMap = new Map(allStaff.map((s) => [s.id, s]));

    return NextResponse.json({
      events: events.map((ev) => {
        const rawTaskIds = Array.isArray(ev.taskIds) ? (ev.taskIds as string[]) : [];
        const rawTrainerIds = Array.isArray(ev.trainerIds) ? (ev.trainerIds as string[]) : [];
        return {
          ...ev,
          taskIds: rawTaskIds,
          tasks: rawTaskIds
            .map((id) => taskMap.get(id))
            .filter((t): t is NonNullable<typeof t> => Boolean(t)),
          trainerIds: rawTrainerIds,
          trainers: rawTrainerIds
            .map((id) => staffMap.get(id))
            .filter((s): s is NonNullable<typeof s> => Boolean(s)),
        };
      }),
      pagination: { limit, offset, total },
    });
  } catch (error) {
    return apiErrorResponse("MASTER_EVENTS_LIST_FAILED", "Không thể tải danh sách sự kiện định kỳ", 500, error);
  }
}

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const parsed = createMasterEventSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { code: "VALIDATION_ERROR", error: "Dữ liệu sự kiện không hợp lệ", issues: parsed.error.issues },
        { status: 400 }
      );
    }

    const { taskIds, trainerIds, allowedTiers, startTimeUtc, endTimeUtc, ...rest } = parsed.data;
    const [event, linkedTasks, linkedTrainers] = await Promise.all([
      prisma.masterEvent.create({
        data: {
          ...rest,
          allowedTiers: allowedTiers as Prisma.InputJsonValue,
          taskIds: taskIds as Prisma.InputJsonValue,
          trainerIds: trainerIds as Prisma.InputJsonValue,
          startTimeUtc: new Date(startTimeUtc),
          endTimeUtc: new Date(endTimeUtc),
        },
        include: { zoom: { select: { meetingUrl: true, passcode: true } } },
      }),
      taskIds.length > 0
        ? prisma.taskLibrary.findMany({ where: { id: { in: taskIds } }, select: { name: true } })
        : Promise.resolve([]),
      trainerIds.length > 0
        ? prisma.user.findMany({ where: { id: { in: trainerIds } }, select: { fullName: true, email: true } })
        : Promise.resolve([]),
    ]);

    const sharedCalendar = await syncWorkEventToSharedCalendar({
      sourceKey: `master:${event.id}`,
      title: event.title,
      category: event.eventType === "COHORT_EVENT" ? "COHORT_EVENT" : "GROUP_COACHING",
      startTimeUtc: event.startTimeUtc,
      endTimeUtc: event.endTimeUtc,
      location: event.zoom?.meetingUrl,
      attendeeEmails: linkedTrainers.map((t) => t.email),
      descriptionLines: [
        `Loại sự kiện: ${event.eventType}`,
        `Đầu việc mặc định: ${linkedTasks.map((t) => t.name).join(" → ") || "Chưa gán"}`,
        `Giảng viên phụ trách: ${linkedTrainers.map((t) => t.fullName).join(", ") || "Chưa phân công"}`,
        `Gói được tham gia: ${allowedTiers.join(", ")}`,
        `Link One Zoom: ${event.zoom?.meetingUrl ?? "Chưa gán"} | Passcode: ${event.zoom?.passcode ?? "—"}`,
      ],
    });

    return NextResponse.json({ event, sharedCalendar }, { status: 201 });
  } catch (error) {
    return apiErrorResponse("MASTER_EVENT_CREATE_FAILED", "Không thể tạo sự kiện", 500, error);
  }
}
