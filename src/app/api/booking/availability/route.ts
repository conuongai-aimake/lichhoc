import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import {
  scanOneOnOneAvailability,
  getCalendarWeekKeyGmt7,
  type StaffCandidateInput,
  type ZoomRoomInput,
  type TimeRange,
} from "@/engine";
import { apiErrorResponse } from "@/lib/api-error";

const availabilitySchema = z.object({
  enrollmentId: z.string().min(1),
  sequenceOrder: z.number().int().min(1),
  windowStartUtc: z.string().datetime(),
  windowEndUtc: z.string().datetime(),
  excludeBookedSessionIds: z.array(z.string()).optional().default([]),
  existingSessionStartsUtc: z.array(z.string().datetime()).optional().default([]),
});

/**
 * Tìm mốc 00:00 Thứ 2 (GMT+7) của tuần dương lịch kế tiếp để nhảy qua tuần đã chạm trần maxSessionsPerWeek.
 */
function nextMondayStartUtcGmt7(dateUtc: Date): Date {
  const gmt7OffsetMs = 7 * 60 * 60 * 1000;
  const local = new Date(dateUtc.getTime() + gmt7OffsetMs);
  const day = local.getUTCDay(); // 0 = CN, 1 = T2 ... 6 = T7
  const daysUntilNextMonday = day === 0 ? 1 : 8 - day;
  const nextMonLocalMs = Date.UTC(
    local.getUTCFullYear(),
    local.getUTCMonth(),
    local.getUTCDate() + daysUntilNextMonday,
    0,
    0,
    0,
    0
  );
  return new Date(nextMonLocalMs - gmt7OffsetMs);
}

/**
 * SRS FR-07: Quét ma trận khả dụng cho từng buổi (ONE_ON_ONE hoặc GROUP_RECURRING).
 */
export async function POST(req: Request) {
  try {
    const body = await req.json();
    const parsed = availabilitySchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Tham số tìm khung giờ không hợp lệ", issues: parsed.error.issues },
        { status: 400 }
      );
    }

    const {
      enrollmentId,
      sequenceOrder,
      windowStartUtc,
      windowEndUtc,
      excludeBookedSessionIds,
      existingSessionStartsUtc,
    } = parsed.data;
    const enrollment = await prisma.enrollment.findUnique({
      where: { id: enrollmentId },
      include: {
        template: {
          include: { templateSessions: { orderBy: { sequenceOrder: "asc" } } },
        },
      },
    });

    if (!enrollment) {
      return NextResponse.json({ error: "Không tìm thấy hồ sơ ghi danh" }, { status: 404 });
    }

    const tplSession = enrollment.template.templateSessions.find(
      (s) => s.sequenceOrder === sequenceOrder
    );
    if (!tplSession) {
      return NextResponse.json({ error: "Không tìm thấy cấu hình buổi học" }, { status: 404 });
    }

    // Tính số buổi đã đặt trong từng tuần dương lịch (GMT+7) để chặn vượt max_sessions_per_week ngay lúc quét lịch
    const weekCounts = new Map<string, number>();
    for (const iso of existingSessionStartsUtc) {
      const wk = getCalendarWeekKeyGmt7(new Date(iso));
      weekCounts.set(wk, (weekCounts.get(wk) ?? 0) + 1);
    }
    const maxPerWeek = enrollment.template.maxSessionsPerWeek;
    const isWeekAvailable = (dateUtc: Date) =>
      (weekCounts.get(getCalendarWeekKeyGmt7(dateUtc)) ?? 0) < maxPerWeek;

    let winStart = new Date(windowStartUtc);
    let winEnd = new Date(windowEndUtc);
    const enrollmentEndMs = enrollment.endDate.getTime();
    const requestedSpanMs = Math.max(winEnd.getTime() - winStart.getTime(), 14 * 86_400_000);

    // Nếu mốc bắt đầu quét nằm trong tuần đã đủ maxSessionsPerWeek, tự nhảy sang 00:00 Thứ 2 tuần kế tiếp
    let guard = 0;
    while (!isWeekAvailable(winStart) && winStart.getTime() < enrollmentEndMs && guard < 12) {
      winStart = nextMondayStartUtcGmt7(winStart);
      winEnd = new Date(Math.min(winStart.getTime() + requestedSpanMs, enrollmentEndMs));
      guard++;
    }

    if (winStart.getTime() >= winEnd.getTime() || winStart.getTime() >= enrollmentEndMs) {
      return NextResponse.json({
        mode: tplSession.sessionMode,
        slots: [],
        effectiveWindowStartUtc: winStart.toISOString(),
        effectiveWindowEndUtc: winEnd.toISOString(),
      });
    }

    // Branch A: GROUP_RECURRING -> list open master_events with capacity < max_capacity
    // kèm theo danh sách đầu việc mặc định (taskIds) & giảng viên phụ trách (trainerIds) của ca sẵn có
    if (tplSession.sessionMode === "GROUP_RECURRING") {
      const [groupEvents, allTasks, allStaff] = await Promise.all([
        prisma.masterEvent.findMany({
          where: {
            eventType: "GROUP_RECURRING",
            startTimeUtc: { gte: winStart, lte: winEnd },
          },
          include: {
            zoom: { select: { id: true, label: true } },
            _count: { select: { bookedSessions: true } },
          },
          orderBy: { startTimeUtc: "asc" },
        }),
        prisma.taskLibrary.findMany({ select: { id: true, name: true } }),
        prisma.user.findMany({
          where: { OR: [{ role: "STAFF" }, { staffProfile: { isNot: null } }] },
          select: { id: true, fullName: true },
        }),
      ]);

      const taskNameMap = new Map(allTasks.map((t) => [t.id, t.name]));
      const staffNameMap = new Map(allStaff.map((s) => [s.id, s.fullName]));
      const fallbackTaskIds = Array.isArray(tplSession.taskIds) ? (tplSession.taskIds as string[]) : [];

      const availableGroupSlots = groupEvents
        .filter((evt) => {
          const allowed = Array.isArray(evt.allowedTiers) ? (evt.allowedTiers as string[]) : [];
          return (
            allowed.includes(enrollment.template.tier) &&
            evt._count.bookedSessions < evt.maxCapacity &&
            isWeekAvailable(evt.startTimeUtc)
          );
        })
        .map((evt) => {
          const eventTaskIds =
            Array.isArray(evt.taskIds) && (evt.taskIds as string[]).length > 0
              ? (evt.taskIds as string[])
              : fallbackTaskIds;
          const eventTrainerIds = Array.isArray(evt.trainerIds) ? (evt.trainerIds as string[]) : [];
          const primaryTrainerId = eventTrainerIds[0];

          return {
            masterEventId: evt.id,
            title: evt.title,
            startUtc: evt.startTimeUtc.toISOString(),
            endUtc: evt.endTimeUtc.toISOString(),
            zoomId: evt.zoom?.id ?? null,
            zoomLabel: evt.zoom?.label ?? "Chưa gắn phòng",
            seatsRemaining: evt.maxCapacity - evt._count.bookedSessions,
            maxCapacity: evt.maxCapacity,
            taskNames: eventTaskIds.map((id) => taskNameMap.get(id)).filter(Boolean),
            assignments: primaryTrainerId
              ? eventTaskIds.map((taskId) => ({
                  taskId,
                  staffId: primaryTrainerId,
                  staffName: staffNameMap.get(primaryTrainerId) ?? "Giảng viên",
                  startUtc: evt.startTimeUtc.toISOString(),
                  endUtc: evt.endTimeUtc.toISOString(),
                }))
              : [],
          };
        });

      return NextResponse.json({
        mode: "GROUP_RECURRING",
        slots: availableGroupSlots,
      });
    }

    // Branch B: ONE_ON_ONE -> run full Scheduling Engine (5h/1.5h + Zero-Gap + Zoom Bin-Packing)
    const taskIds = Array.isArray(tplSession.taskIds) ? (tplSession.taskIds as string[]) : [];
    const [allTasks, staffUsers, zoomRooms, activeSessions, activeEvents, maxZoomSetting] =
      await Promise.all([
        prisma.taskLibrary.findMany(),
        prisma.user.findMany({
          where: {
            status: "ACTIVE",
            OR: [{ role: "STAFF" }, { staffProfile: { isNot: null } }],
          },
          include: {
            staffProfile: true,
            sessionTaskAssignments: {
              where: {
                ...(excludeBookedSessionIds.length > 0
                  ? { bookedSessionId: { notIn: excludeBookedSessionIds } }
                  : {}),
                startTimeUtc: {
                  gte: new Date(winStart.getTime() - 7 * 86_400_000),
                  lte: new Date(winEnd.getTime() + 7 * 86_400_000),
                },
              },
              include: { task: { select: { bufferMinutes: true } } },
            },
            scheduleEvents: {
              where: {
                status: "ACTIVE",
                endTimeUtc: { gte: new Date(winStart.getTime() - 86_400_000) },
                startTimeUtc: { lte: new Date(winEnd.getTime() + 86_400_000) },
              },
            },
          },
        }),
        prisma.zoomPool.findMany({
          where: { status: "ACTIVE" },
          include: {
            bookedSessions: {
              where: {
                ...(excludeBookedSessionIds.length > 0
                  ? { id: { notIn: excludeBookedSessionIds } }
                  : {}),
                startTimeUtc: { not: null },
                endTimeUtc: { not: null },
                attendanceStatus: { not: "RESCHEDULED" },
              },
              select: { startTimeUtc: true, endTimeUtc: true },
            },
            masterEvents: {
              select: { startTimeUtc: true, endTimeUtc: true },
            },
          },
        }),
        prisma.bookedSession.findMany({
          where: {
            ...(excludeBookedSessionIds.length > 0
              ? { id: { notIn: excludeBookedSessionIds } }
              : {}),
            startTimeUtc: { gte: new Date(winStart.getTime() - 3_600_000), lte: winEnd },
            endTimeUtc: { not: null },
            attendanceStatus: { not: "RESCHEDULED" },
          },
          select: { startTimeUtc: true, endTimeUtc: true },
        }),
        prisma.masterEvent.findMany({
          where: {
            startTimeUtc: { gte: new Date(winStart.getTime() - 3_600_000), lte: winEnd },
          },
          select: { startTimeUtc: true, endTimeUtc: true },
        }),
        prisma.systemSetting.findUnique({ where: { key: "MAX_CONCURRENT_ZOOM" } }),
      ]);

    const taskMap = new Map(allTasks.map((t) => [t.id, t]));
    const sessionTasks = taskIds
      .map((id) => taskMap.get(id))
      .filter((t): t is NonNullable<typeof t> => Boolean(t))
      .map((t) => ({
        id: t.id,
        name: t.name,
        durationMinutes: t.durationMinutes,
        bufferMinutes: t.bufferMinutes,
      }));

    const shortestTaskMinutesInLibrary = Math.min(
      ...allTasks.map((t) => t.durationMinutes),
      30
    );

    const staffCandidates: StaffCandidateInput[] = staffUsers
      .filter((u) => u.staffProfile)
      .map((u) => {
        const profile = u.staffProfile!;
        const existingShifts = u.sessionTaskAssignments.map((a) => ({
          startUtc: a.startTimeUtc,
          endUtc: a.endTimeUtc,
          bufferMinutes: a.task.bufferMinutes,
          taskId: a.taskId,
        }));
        const weeklyScheduledMinutes = existingShifts.reduce(
          (acc, s) => acc + (s.endUtc.getTime() - s.startUtc.getTime()) / 60_000,
          0
        );
        const rawBusy = Array.isArray(profile.externalBusyBlocks)
          ? (profile.externalBusyBlocks as Array<{ startUtc: string; endUtc: string }>)
          : [];

        return {
          staffId: u.id,
          fullName: u.fullName,
          timezone: u.timezone,
          capableTaskIds: Array.isArray(profile.capableTaskIds)
            ? (profile.capableTaskIds as string[])
            : [],
          weeklyWorkingHours: (profile.weeklyWorkingHours ??
            {}) as unknown as StaffCandidateInput["weeklyWorkingHours"],
          mandatoryRestBlocks: Array.isArray(profile.mandatoryRestBlocks)
            ? (profile.mandatoryRestBlocks as unknown as StaffCandidateInput["mandatoryRestBlocks"])
            : [],
          externalBusyBlocks: rawBusy.map((b) => ({
            startUtc: new Date(b.startUtc),
            endUtc: new Date(b.endUtc),
          })),
          otherScheduleEvents: u.scheduleEvents.map((evt) => ({
            id: evt.id,
            title: evt.title,
            sourceModule: evt.sourceModule,
            startUtc: evt.startTimeUtc,
            endUtc: evt.endTimeUtc,
            blocksBooking: evt.blocksBooking,
            countsTowardHealthRule: evt.countsTowardHealthRule,
          })),
          existingShifts,
          weeklyScheduledMinutes,
        };
      });

    const zoomPoolInput: ZoomRoomInput[] = zoomRooms.map((z) => ({
      id: z.id,
      label: z.label,
      meetingUrl: z.meetingUrl,
      meetingId: z.meetingId,
      passcode: z.passcode,
      capacityTier: z.capacityTier,
      status: z.status,
      bookedRanges: [
        ...z.bookedSessions
          .filter((b) => b.startTimeUtc && b.endTimeUtc)
          .map((b) => ({ startUtc: b.startTimeUtc!, endUtc: b.endTimeUtc! })),
        ...z.masterEvents.map((e) => ({ startUtc: e.startTimeUtc, endUtc: e.endTimeUtc })),
      ],
    }));

    const allActiveZoomEvents: TimeRange[] = [
      ...activeSessions
        .filter((s) => s.startTimeUtc && s.endTimeUtc)
        .map((s) => ({ startUtc: s.startTimeUtc!, endUtc: s.endTimeUtc! })),
      ...activeEvents.map((e) => ({ startUtc: e.startTimeUtc, endUtc: e.endTimeUtc })),
    ];

    const rawSlots = scanOneOnOneAvailability({
      windowStartUtc: winStart,
      windowEndUtc: winEnd,
      tasks: sessionTasks,
      executionType: tplSession.executionType,
      shortestTaskMinutesInLibrary,
      staffCandidates,
      zoomPool: zoomPoolInput,
      allActiveZoomEvents,
      maxConcurrentZoom: Number(maxZoomSetting?.value ?? 5),
      requiredZoomCapacity: 100,
    });

    // Lọc bỏ mọi khung giờ rơi vào tuần dương lịch đã đạt trần max_sessions_per_week
    const slots = rawSlots.filter((s) => isWeekAvailable(s.startUtc));

    return NextResponse.json({
      mode: "ONE_ON_ONE",
      effectiveWindowStartUtc: winStart.toISOString(),
      effectiveWindowEndUtc: winEnd.toISOString(),
      slots: slots.map((s) => ({
        ...s,
        startUtc: s.startUtc.toISOString(),
        endUtc: s.endUtc.toISOString(),
        assignments: s.assignments.map((a) => ({
          ...a,
          startUtc: a.startUtc.toISOString(),
          endUtc: a.endUtc.toISOString(),
        })),
      })),
    });
  } catch (error) {
    return apiErrorResponse("AVAILABILITY_SCAN_FAILED", "Lỗi khi quét ma trận lịch trống.", 500, error);
  }
}
