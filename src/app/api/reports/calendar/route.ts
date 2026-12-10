import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { hasReachedFiveHourCap } from "@/engine";
import { apiErrorResponse } from "@/lib/api-error";
import { VIETNAM_TIMEZONE } from "@/lib/timezone";

export interface CalendarGridItem {
  id: string;
  title: string;
  category: "ONE_ON_ONE" | "GROUP_RECURRING" | "COHORT_EVENT" | "MANDATORY_REST" | "OTHER_MODULE";
  dateKeyGmt7: string; // YYYY-MM-DD in GMT+7
  startHourGmt7: number; // e.g. 9.5 for 09:30
  endHourGmt7: number;
  startTimeLabel: string; // HH:mm
  endTimeLabel: string;
  staffIds: string[];
  staffNames: string[];
  zoomId: string | null;
  zoomLabel: string | null;
  zoomTier: number | null;
  attendanceStatus?: string;
  overtimeMinutes?: number;
  overtimeOverlapAlert?: boolean;
}

function toGmt7Parts(utcDate: Date) {
  const gmt7 = new Date(utcDate.getTime() + 7 * 3_600_000);
  const y = gmt7.getUTCFullYear();
  const m = String(gmt7.getUTCMonth() + 1).padStart(2, "0");
  const d = String(gmt7.getUTCDate()).padStart(2, "0");
  const hh = gmt7.getUTCHours();
  const mm = gmt7.getUTCMinutes();
  return {
    dateKeyGmt7: `${y}-${m}-${d}`,
    hourFloat: Number((hh + mm / 60).toFixed(2)),
    timeLabel: `${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}`,
    dayOfWeek: gmt7.getUTCDay(),
  };
}

function parseHhMmFloat(hhmm: string): number {
  const [h, m] = hhmm.split(":").map(Number);
  return Number(((h || 0) + (m || 0) / 60).toFixed(2));
}

/**
 * SRS v1.1 Mục 2: API Báo cáo Lịch Tuần & Lịch Tháng Dạng Lưới (Cố định GMT+7).
 * Hỗ trợ lọc chính xác theo staffId, zoomId, zoomTier (100/300/500), bao gồm cả lịch bận đa phân hệ/Google Calendar
 * và phát hiện cảnh báo đỏ (chạm trần 5h / thiếu Zoom).
 */
export async function GET(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    const startDateStr = searchParams.get("startDate"); // YYYY-MM-DD (GMT+7)
    const endDateStr = searchParams.get("endDate"); // YYYY-MM-DD (GMT+7)
    const staffId = searchParams.get("staffId") || undefined;
    const zoomId = searchParams.get("zoomId") || undefined;
    const zoomTierParam = searchParams.get("zoomTier");
    const zoomTier = zoomTierParam ? Number(zoomTierParam) : undefined;

    const nowGmt7 = new Date(Date.now() + 7 * 3_600_000);
    const defaultStart = startDateStr
      ? new Date(`${startDateStr}T00:00:00+07:00`)
      : new Date(Date.UTC(nowGmt7.getUTCFullYear(), nowGmt7.getUTCMonth(), 1) - 7 * 3_600_000);
    const defaultEnd = endDateStr
      ? new Date(`${endDateStr}T23:59:59+07:00`)
      : new Date(
          Date.UTC(nowGmt7.getUTCFullYear(), nowGmt7.getUTCMonth() + 1, 0, 23, 59, 59) - 7 * 3_600_000
        );

    const [bookedSessions, masterEvents, staffScheduleEvents, staffUsers, zoomRooms, maxZoomSetting] =
      await Promise.all([
        prisma.bookedSession.findMany({
          where: {
            startTimeUtc: { lte: defaultEnd },
            endTimeUtc: { gte: defaultStart },
            attendanceStatus: { not: "RESCHEDULED" },
          },
          include: {
            zoom: { select: { id: true, label: true, capacityTier: true } },
            assignments: { include: { staff: { select: { id: true, fullName: true } } } },
            enrollment: { include: { student: { select: { fullName: true } } } },
          },
          orderBy: { startTimeUtc: "asc" },
        }),
        prisma.masterEvent.findMany({
          where: {
            startTimeUtc: { lte: defaultEnd },
            endTimeUtc: { gte: defaultStart },
          },
          include: { zoom: { select: { id: true, label: true, capacityTier: true } } },
          orderBy: { startTimeUtc: "asc" },
        }),
        prisma.staffScheduleEvent.findMany({
          where: {
            status: "ACTIVE",
            ...(staffId ? { staffId } : {}),
            startTimeUtc: { lte: defaultEnd },
            endTimeUtc: { gte: defaultStart },
          },
          include: {
            staff: { select: { id: true, fullName: true } },
          },
          orderBy: { startTimeUtc: "asc" },
        }),
        prisma.user.findMany({
          where: { OR: [{ role: "STAFF" }, { staffProfile: { isNot: null } }] },
          include: { staffProfile: true },
          orderBy: { fullName: "asc" },
        }),
        prisma.zoomPool.findMany({
          select: { id: true, label: true, capacityTier: true },
          orderBy: { capacityTier: "asc" },
        }),
        prisma.systemSetting.findUnique({ where: { key: "MAX_CONCURRENT_ZOOM" } }),
      ]);

    const staffNameMap = new Map(staffUsers.map((u) => [u.id, u.fullName]));
    const maxConcurrentZoom = Number(maxZoomSetting?.value ?? 5);
    const items: CalendarGridItem[] = [];
    const staffDayShifts = new Map<string, Array<{ startUtc: Date; endUtc: Date }>>();
    const dayZoomEvents = new Map<string, Array<{ startUtc: Date; endUtc: Date }>>();

    // 1. Booked Sessions (1:1 or Group) — khử trùng lặp staffIds khi 1 buổi có nhiều đầu việc cùng 1 GV
    for (const s of bookedSessions) {
      if (!s.startTimeUtc || !s.endTimeUtc) continue;
      const sStaffIds = Array.from(new Set(s.assignments.map((a) => a.staffId)));
      const sStaffNames = Array.from(new Set(s.assignments.map((a) => a.staff.fullName)));

      if (staffId && !sStaffIds.includes(staffId)) continue;
      if (zoomId && s.zoomId !== zoomId) continue;
      if (zoomTier && s.zoom?.capacityTier !== zoomTier) continue;

      const startP = toGmt7Parts(s.startTimeUtc);
      const endP = toGmt7Parts(s.actualEndTimeUtc ?? s.endTimeUtc);
      const isPendingConfirm =
        (s.attendanceStatus === "PENDING" || s.attendanceStatus === "PENDING_CONFIRMATION") &&
        s.endTimeUtc.getTime() < Date.now();

      items.push({
        id: s.id,
        title: `${s.title} (${s.enrollment.student.fullName})`,
        category: s.sessionMode === "ONE_ON_ONE" ? "ONE_ON_ONE" : "GROUP_RECURRING",
        dateKeyGmt7: startP.dateKeyGmt7,
        startHourGmt7: startP.hourFloat,
        endHourGmt7: Math.max(endP.hourFloat, startP.hourFloat + 0.5),
        startTimeLabel: startP.timeLabel,
        endTimeLabel: endP.timeLabel,
        staffIds: sStaffIds,
        staffNames: sStaffNames,
        zoomId: s.zoom?.id ?? null,
        zoomLabel: s.zoom?.label ?? null,
        zoomTier: s.zoom?.capacityTier ?? null,
        attendanceStatus: isPendingConfirm ? "PENDING_CONFIRMATION" : s.attendanceStatus,
        overtimeMinutes: s.overtimeMinutes,
        overtimeOverlapAlert: s.overtimeOverlapAlert,
      });

      for (const sid of sStaffIds) {
        const key = `${startP.dateKeyGmt7}|${sid}`;
        const list = staffDayShifts.get(key) ?? [];
        list.push({ startUtc: s.startTimeUtc, endUtc: s.actualEndTimeUtc ?? s.endTimeUtc });
        staffDayShifts.set(key, list);
      }

      const zList = dayZoomEvents.get(startP.dateKeyGmt7) ?? [];
      zList.push({ startUtc: s.startTimeUtc, endUtc: s.endTimeUtc });
      dayZoomEvents.set(startP.dateKeyGmt7, zList);
    }

    // 2. Master Events (Group Recurring / Cohort Events)
    for (const ev of masterEvents) {
      const evStaffIds = Array.isArray(ev.trainerIds)
        ? Array.from(new Set(ev.trainerIds as string[]))
        : [];
      if (staffId && !evStaffIds.includes(staffId)) continue;
      if (zoomId && ev.zoomId !== zoomId) continue;
      if (zoomTier && ev.zoom?.capacityTier !== zoomTier) continue;

      const startP = toGmt7Parts(ev.startTimeUtc);
      const endP = toGmt7Parts(ev.endTimeUtc);
      const evStaffNames = evStaffIds
        .map((id) => staffNameMap.get(id))
        .filter((n): n is string => Boolean(n));

      items.push({
        id: ev.id,
        title: ev.title,
        category: ev.eventType === "COHORT_EVENT" ? "COHORT_EVENT" : "GROUP_RECURRING",
        dateKeyGmt7: startP.dateKeyGmt7,
        startHourGmt7: startP.hourFloat,
        endHourGmt7: Math.max(endP.hourFloat, startP.hourFloat + 0.5),
        startTimeLabel: startP.timeLabel,
        endTimeLabel: endP.timeLabel,
        staffIds: evStaffIds,
        staffNames: evStaffNames,
        zoomId: ev.zoom?.id ?? null,
        zoomLabel: ev.zoom?.label ?? null,
        zoomTier: ev.zoom?.capacityTier ?? null,
      });

      for (const sid of evStaffIds) {
        const key = `${startP.dateKeyGmt7}|${sid}`;
        const list = staffDayShifts.get(key) ?? [];
        list.push({ startUtc: ev.startTimeUtc, endUtc: ev.endTimeUtc });
        staffDayShifts.set(key, list);
      }

      const zList = dayZoomEvents.get(startP.dateKeyGmt7) ?? [];
      zList.push({ startUtc: ev.startTimeUtc, endUtc: ev.endTimeUtc });
      dayZoomEvents.set(startP.dateKeyGmt7, zList);
    }

    // 3. Lịch sự kiện khác / Google Calendar bận của Giảng viên (staff_schedule_events)
    if (!zoomId && !zoomTier) {
      for (const evt of staffScheduleEvents) {
        const startP = toGmt7Parts(evt.startTimeUtc);
        const endP = toGmt7Parts(evt.endTimeUtc);
        const isAllDayOrMultiDay = endP.dateKeyGmt7 !== startP.dateKeyGmt7;

        items.push({
          id: `staff-evt-${evt.id}`,
          title: `${evt.title} (${evt.staff.fullName})`,
          category: "OTHER_MODULE",
          dateKeyGmt7: startP.dateKeyGmt7,
          startHourGmt7: Math.max(7, startP.hourFloat),
          endHourGmt7: isAllDayOrMultiDay ? 22 : Math.max(endP.hourFloat, startP.hourFloat + 0.5),
          startTimeLabel: isAllDayOrMultiDay ? "Cả ngày" : startP.timeLabel,
          endTimeLabel: isAllDayOrMultiDay ? "" : endP.timeLabel,
          staffIds: [evt.staffId],
          staffNames: [evt.staff.fullName],
          zoomId: null,
          zoomLabel: null,
          zoomTier: null,
        });

        if (evt.countsTowardHealthRule) {
          const key = `${startP.dateKeyGmt7}|${evt.staffId}`;
          const list = staffDayShifts.get(key) ?? [];
          list.push({ startUtc: evt.startTimeUtc, endUtc: evt.endTimeUtc });
          staffDayShifts.set(key, list);
        }
      }
    }

    // 4. Mandatory Rest Blocks (giờ nghỉ bắt buộc / khung giờ không làm việc mặc định)
    if (!zoomId && !zoomTier) {
      const targetStaffForRest = staffId
        ? staffUsers.filter((u) => u.id === staffId)
        : staffUsers.slice(0, 1);

      const dayMs = 86_400_000;
      for (let t = defaultStart.getTime(); t <= defaultEnd.getTime(); t += dayMs) {
        const p = toGmt7Parts(new Date(t + 12 * 3_600_000));
        for (const st of targetStaffForRest) {
          const blocks = Array.isArray(st.staffProfile?.mandatoryRestBlocks)
            ? (st.staffProfile.mandatoryRestBlocks as Array<{
                dayOfWeek: number;
                start: string;
                end: string;
                reason?: string;
              }>)
            : [];
          for (const b of blocks) {
            if (b.dayOfWeek !== p.dayOfWeek) continue;
            items.push({
              id: `rest-${st.id}-${p.dateKeyGmt7}-${b.start}`,
              title: `${b.reason ?? "Giờ nghỉ bắt buộc"} (${st.fullName})`,
              category: "MANDATORY_REST",
              dateKeyGmt7: p.dateKeyGmt7,
              startHourGmt7: parseHhMmFloat(b.start),
              endHourGmt7: parseHhMmFloat(b.end),
              startTimeLabel: b.start,
              endTimeLabel: b.end,
              staffIds: [st.id],
              staffNames: [st.fullName],
              zoomId: null,
              zoomLabel: null,
              zoomTier: null,
            });
          }
        }
      }
    }

    // 5. Daily summary & red alerts (5h cap reached or concurrent Zoom >= MAX_CONCURRENT_ZOOM)
    const dailyAlerts: Record<string, { fiveHourCapAlert: boolean; zoomShortageAlert: boolean }> = {};
    for (const [key, shifts] of staffDayShifts.entries()) {
      const [dateKey] = key.split("|");
      if (hasReachedFiveHourCap(shifts)) {
        dailyAlerts[dateKey] = {
          ...(dailyAlerts[dateKey] ?? { fiveHourCapAlert: false, zoomShortageAlert: false }),
          fiveHourCapAlert: true,
        };
      }
    }
    for (const [dateKey, zEvents] of dayZoomEvents.entries()) {
      for (const e of zEvents) {
        const concurrent = zEvents.filter(
          (other) => other.startUtc < e.endUtc && e.startUtc < other.endUtc
        ).length;
        if (concurrent >= maxConcurrentZoom) {
          dailyAlerts[dateKey] = {
            ...(dailyAlerts[dateKey] ?? { fiveHourCapAlert: false, zoomShortageAlert: false }),
            zoomShortageAlert: true,
          };
          break;
        }
      }
    }

    return NextResponse.json({
      timezone: VIETNAM_TIMEZONE,
      items,
      dailyAlerts,
      filters: {
        staff: staffUsers.map((u) => ({ id: u.id, fullName: u.fullName })),
        zoomRooms,
      },
    });
  } catch (error) {
    return apiErrorResponse("CALENDAR_REPORT_FAILED", "Không thể tải báo cáo lịch dạng lưới", 500, error);
  }
}
