import type { ScheduledShift, ScoredStaffResult, TimeRange } from "./types";

const ADJACENT_BONUS = 100;
const MICRO_GAP_PENALTY = 80;
const MAX_LOAD_BALANCE_BONUS = 30;
const REFERENCE_WEEKLY_MINUTES = 40 * 60; // 40h/week baseline

function diffMinutes(a: Date, b: Date): number {
  return (b.getTime() - a.getTime()) / 60_000;
}

export interface ZeroGapScoreInput {
  staffId: string;
  fullName: string;
  existingDayShifts: ScheduledShift[];
  candidateShift: TimeRange;
  candidateBufferMinutes: number;
  shortestTaskMinutes: number;
  weeklyScheduledMinutes: number;
}

/**
 * SRS 4.2: Thuật toán Chấm điểm Khớp liền lịch (Zero-Gap Slot Scoring)
 * Score(S) = P_adjacent (+100) - P_micro_gap (-80) + P_load_balance (+0..+30)
 */
export function scoreStaffSlot(input: ZeroGapScoreInput): ScoredStaffResult {
  const {
    staffId,
    fullName,
    existingDayShifts,
    candidateShift,
    candidateBufferMinutes,
    shortestTaskMinutes,
    weeklyScheduledMinutes,
  } = input;

  const sorted = [...existingDayShifts].sort(
    (a, b) => a.startUtc.getTime() - b.startUtc.getTime()
  );

  // Find immediate predecessor and successor on the same day
  let prevShift: ScheduledShift | undefined;
  let nextShift: ScheduledShift | undefined;

  for (const s of sorted) {
    if (s.endUtc.getTime() <= candidateShift.startUtc.getTime()) {
      prevShift = s;
    } else if (!nextShift && s.startUtc.getTime() >= candidateShift.endUtc.getTime()) {
      nextShift = s;
    }
  }

  let adjacent = 0;
  let microGap = 0;

  if (prevShift) {
    const prevBuffer = prevShift.bufferMinutes ?? 0;
    const rawGapBefore = diffMinutes(prevShift.endUtc, candidateShift.startUtc);
    const effectiveGapBefore = rawGapBefore - prevBuffer;

    if (Math.abs(effectiveGapBefore) <= 1 || Math.abs(rawGapBefore) <= 1) {
      adjacent = ADJACENT_BONUS;
    } else if (effectiveGapBefore > 0 && effectiveGapBefore < shortestTaskMinutes) {
      microGap = MICRO_GAP_PENALTY;
    }
  }

  if (nextShift) {
    const rawGapAfter = diffMinutes(candidateShift.endUtc, nextShift.startUtc);
    const effectiveGapAfter = rawGapAfter - candidateBufferMinutes;

    if (Math.abs(effectiveGapAfter) <= 1 || Math.abs(rawGapAfter) <= 1) {
      adjacent = ADJACENT_BONUS;
    } else if (effectiveGapAfter > 0 && effectiveGapAfter < shortestTaskMinutes) {
      microGap = MICRO_GAP_PENALTY;
    }
  }

  // Load balance: inversely proportional to weekly scheduled hours (+0..+30)
  const clampedWeekly = Math.max(0, Math.min(weeklyScheduledMinutes, REFERENCE_WEEKLY_MINUTES));
  const loadBalance = Number(
    (MAX_LOAD_BALANCE_BONUS * (1 - clampedWeekly / REFERENCE_WEEKLY_MINUTES)).toFixed(2)
  );

  const score = Number((adjacent - microGap + loadBalance).toFixed(2));

  return {
    staffId,
    fullName,
    score,
    breakdown: {
      adjacent,
      microGap: microGap > 0 ? -microGap : 0,
      loadBalance,
    },
  };
}
