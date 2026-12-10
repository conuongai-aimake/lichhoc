import { evaluateHealthRule } from "./health-rule";
import { scoreStaffSlot } from "./zero-gap-scoring";
import { allocateZoomRoom } from "./zoom-allocator";
import type {
  AvailableSlotOption,
  StaffCandidateInput,
  TaskAssignmentSlot,
  TaskDefinition,
  TimeRange,
  ZoomRoomInput,
} from "./types";

function overlaps(aStart: Date, aEnd: Date, bStart: Date, bEnd: Date): boolean {
  return aStart.getTime() < bEnd.getTime() && bStart.getTime() < aEnd.getTime();
}

function getLocalDayAndMinutes(utcDate: Date, offsetHours = 7): { dayOfWeek: number; minutesOfDay: number; dayKey: string } {
  const local = new Date(utcDate.getTime() + offsetHours * 3_600_000);
  const dayOfWeek = local.getUTCDay();
  const minutesOfDay = local.getUTCHours() * 60 + local.getUTCMinutes();
  const dayKey = `${local.getUTCFullYear()}-${String(local.getUTCMonth() + 1).padStart(2, "0")}-${String(local.getUTCDate()).padStart(2, "0")}`;
  return { dayOfWeek, minutesOfDay, dayKey };
}

function parseHhMm(hhmm: string): number {
  const [h, m] = hhmm.split(":").map(Number);
  return (h || 0) * 60 + (m || 0);
}

function isWithinWorkingHoursAndNotResting(staff: StaffCandidateInput, slot: TimeRange): boolean {
  const startLocal = getLocalDayAndMinutes(slot.startUtc);
  const endLocal = getLocalDayAndMinutes(slot.endUtc);
  // Disallow midnight-crossing sessions for simplicity in single-day working windows
  if (startLocal.dayKey !== endLocal.dayKey) return false;

  const windows = staff.weeklyWorkingHours[String(startLocal.dayOfWeek)] ?? [];
  const fitsWorkingWindow = windows.some((w) => {
    const wStart = parseHhMm(w.start);
    const wEnd = parseHhMm(w.end);
    return startLocal.minutesOfDay >= wStart && endLocal.minutesOfDay <= wEnd;
  });

  if (!fitsWorkingWindow) return false;

  // Check mandatory rest blocks (FR-02)
  const hitsRest = staff.mandatoryRestBlocks.some((rb) => {
    if (rb.dayOfWeek !== startLocal.dayOfWeek) return false;
    const rStart = parseHhMm(rb.start);
    const rEnd = parseHhMm(rb.end);
    return startLocal.minutesOfDay < rEnd && rStart < endLocal.minutesOfDay;
  });

  if (hitsRest) return false;

  // Check Google Calendar external Busy blocks (FR-02)
  const hitsExternalBusy = staff.externalBusyBlocks.some((b) =>
    overlaps(slot.startUtc, slot.endUtc, b.startUtc, b.endUtc)
  );
  if (hitsExternalBusy) return false;

  // Check cross-module staff schedule events (meetings, sales, ops, leave, etc.)
  const hitsOtherScheduleEvent = (staff.otherScheduleEvents ?? []).some(
    (evt) => evt.blocksBooking && overlaps(slot.startUtc, slot.endUtc, evt.startUtc, evt.endUtc)
  );
  if (hitsOtherScheduleEvent) return false;

  // Check existing booked shifts (including buffer)
  const hitsExistingShift = staff.existingShifts.some((s) => {
    const endWithBuffer = new Date(s.endUtc.getTime() + (s.bufferMinutes ?? 0) * 60_000);
    return overlaps(slot.startUtc, slot.endUtc, s.startUtc, endWithBuffer);
  });
  if (hitsExistingShift) return false;

  return true;
}

/**
 * Quét ma trận khả dụng cho buổi 1:1 (hỗ trợ SEQUENTIAL hoặc PARALLEL tasks),
 * kết hợp 3 thuật toán cốt lõi: 5h/1.5h Rule, Zero-Gap Scoring, và Zoom Bin-Packing.
 */
export function scanOneOnOneAvailability(params: {
  windowStartUtc: Date;
  windowEndUtc: Date;
  stepMinutes?: number;
  tasks: TaskDefinition[];
  executionType: "SEQUENTIAL" | "PARALLEL";
  shortestTaskMinutesInLibrary: number;
  staffCandidates: StaffCandidateInput[];
  zoomPool: ZoomRoomInput[];
  allActiveZoomEvents: TimeRange[];
  maxConcurrentZoom: number;
  requiredZoomCapacity?: number;
  maxResults?: number;
}): AvailableSlotOption[] {
  const {
    windowStartUtc,
    windowEndUtc,
    stepMinutes = 30,
    tasks,
    executionType,
    shortestTaskMinutesInLibrary,
    staffCandidates,
    zoomPool,
    allActiveZoomEvents,
    maxConcurrentZoom,
    requiredZoomCapacity = 100,
    maxResults = 40,
  } = params;

  if (tasks.length === 0) return [];

  const totalDurationMinutes =
    executionType === "SEQUENTIAL"
      ? tasks.reduce((sum, t) => sum + t.durationMinutes, 0)
      : Math.max(...tasks.map((t) => t.durationMinutes));

  const results: AvailableSlotOption[] = [];
  const stepMs = stepMinutes * 60_000;
  // Làm tròn lên mốc chẵn gần nhất theo stepMinutes (vd :00 hoặc :30, 00 giây) để không bao giờ lấy phút lẻ tại thời điểm đặt lịch
  const alignedStartMs = Math.ceil(windowStartUtc.getTime() / stepMs) * stepMs;

  for (
    let cursorMs = alignedStartMs;
    cursorMs + totalDurationMinutes * 60_000 <= windowEndUtc.getTime();
    cursorMs += stepMs
  ) {
    const sessionStart = new Date(cursorMs);
    const sessionEnd = new Date(cursorMs + totalDurationMinutes * 60_000);

    // 1. Check Zoom availability first (fast rejection if MAX_CONCURRENT_ZOOM reached)
    const zoomAlloc = allocateZoomRoom({
      slot: { startUtc: sessionStart, endUtc: sessionEnd },
      requiredCapacity: requiredZoomCapacity,
      maxConcurrentZoom,
      zoomPool,
      allActiveZoomEvents,
    });

    if (!zoomAlloc.allocated || !zoomAlloc.zoomRoom) {
      continue;
    }

    // 2. Match staff for each task in the session
    const assignments: TaskAssignmentSlot[] = [];
    const tempAddedShiftsByStaff = new Map<string, TimeRange[]>();
    let allTasksAssigned = true;
    let taskCursorMs = cursorMs;

    for (const task of tasks) {
      const taskStart =
        executionType === "SEQUENTIAL" ? new Date(taskCursorMs) : sessionStart;
      const taskEnd = new Date(taskStart.getTime() + task.durationMinutes * 60_000);
      const taskDayKey = getLocalDayAndMinutes(taskStart).dayKey;

      let bestForTask: TaskAssignmentSlot | null = null;

      for (const staff of staffCandidates) {
        if (!staff.capableTaskIds.includes(task.id)) continue;

        const alreadyPickedInParallel =
          executionType === "PARALLEL" &&
          assignments.some((a) => a.staffId === staff.staffId);
        if (alreadyPickedInParallel) continue;

        if (!isWithinWorkingHoursAndNotResting(staff, { startUtc: taskStart, endUtc: taskEnd })) {
          continue;
        }

        // Same-day shifts + cross-module work events counting toward 5h/1.5h + temp sequential shifts
        const sameDayShifts = staff.existingShifts.filter(
          (s) => getLocalDayAndMinutes(s.startUtc).dayKey === taskDayKey
        );
        const sameDayCrossModuleWork: TimeRange[] = (staff.otherScheduleEvents ?? [])
          .filter(
            (evt) =>
              evt.countsTowardHealthRule &&
              getLocalDayAndMinutes(evt.startUtc).dayKey === taskDayKey
          )
          .map((evt) => ({ startUtc: evt.startUtc, endUtc: evt.endUtc }));
        const tempShifts = tempAddedShiftsByStaff.get(staff.staffId) ?? [];
        const combinedDayShifts: TimeRange[] = [
          ...sameDayShifts,
          ...sameDayCrossModuleWork,
          ...tempShifts,
        ];

        // SRS 4.1 Health Rule (5h / 1.5h)
        const health = evaluateHealthRule(combinedDayShifts, {
          startUtc: taskStart,
          endUtc: taskEnd,
        });
        if (!health.valid) continue;

        // SRS 4.2 Zero-Gap Scoring
        const scored = scoreStaffSlot({
          staffId: staff.staffId,
          fullName: staff.fullName,
          existingDayShifts: sameDayShifts,
          candidateShift: { startUtc: taskStart, endUtc: taskEnd },
          candidateBufferMinutes: task.bufferMinutes,
          shortestTaskMinutes: shortestTaskMinutesInLibrary,
          weeklyScheduledMinutes: staff.weeklyScheduledMinutes,
        });

        if (!bestForTask || scored.score > bestForTask.score) {
          bestForTask = {
            taskId: task.id,
            staffId: staff.staffId,
            staffName: staff.fullName,
            startUtc: taskStart,
            endUtc: taskEnd,
            score: scored.score,
          };
        }
      }

      if (!bestForTask) {
        allTasksAssigned = false;
        break;
      }

      assignments.push(bestForTask);
      const list = tempAddedShiftsByStaff.get(bestForTask.staffId) ?? [];
      list.push({ startUtc: taskStart, endUtc: taskEnd });
      tempAddedShiftsByStaff.set(bestForTask.staffId, list);

      if (executionType === "SEQUENTIAL") {
        taskCursorMs = taskEnd.getTime();
      }
    }

    if (allTasksAssigned) {
      const totalScore = Number(
        assignments.reduce((acc, a) => acc + a.score, 0).toFixed(2)
      );
      results.push({
        startUtc: sessionStart,
        endUtc: sessionEnd,
        totalScore,
        zoomId: zoomAlloc.zoomRoom.id,
        zoomLabel: zoomAlloc.zoomRoom.label,
        assignments,
      });

      if (results.length >= maxResults) break;
    }
  }

  // Sort highest Zero-Gap score first, then earliest time
  return results.sort((a, b) => {
    if (b.totalScore !== a.totalScore) return b.totalScore - a.totalScore;
    return a.startUtc.getTime() - b.startUtc.getTime();
  });
}
