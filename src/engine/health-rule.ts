import type { TimeRange } from "./types";

const MAX_STREAK_MINUTES = 300; // 5 hours
const BREAK_RESET_MINUTES = 90; // 1.5 hours

export interface WorkStreak {
  shifts: TimeRange[];
  totalMinutes: number;
  exceedsLimit: boolean;
}

export interface HealthRuleResult {
  valid: boolean;
  maxStreakMinutes: number;
  streaks: WorkStreak[];
  reason?: string;
}

function diffMinutes(a: Date, b: Date): number {
  return (b.getTime() - a.getTime()) / 60_000;
}

/**
 * SRS 4.1: Thuật toán Kiểm tra Ràng buộc Sức khỏe Nhân sự (5h / 1.5h Rule)
 * - Hợp nhất toàn bộ ca trong ngày D của nhân sự S cùng ca ứng viên, sắp xếp tăng dần theo start.
 * - Gom thành các chuỗi làm việc liên tục (Work Streaks): hai ca liên tiếp thuộc cùng 1 chuỗi
 *   nếu Start(C_{i+1}) - End(C_i) < 90 phút.
 * - Loại trừ nếu tồn tại bất kỳ chuỗi nào có tổng thời lượng thực tế > 300 phút (5 tiếng).
 */
export function evaluateHealthRule(
  existingDayShifts: TimeRange[],
  candidateShift: TimeRange
): HealthRuleResult {
  const merged = [...existingDayShifts, candidateShift].sort(
    (a, b) => a.startUtc.getTime() - b.startUtc.getTime()
  );

  if (merged.length === 0) {
    return { valid: true, maxStreakMinutes: 0, streaks: [] };
  }

  const streaks: WorkStreak[] = [];
  let currentShifts: TimeRange[] = [merged[0]];
  let currentDuration = Math.max(0, diffMinutes(merged[0].startUtc, merged[0].endUtc));
  let currentMaxEnd = merged[0].endUtc;

  for (let i = 1; i < merged.length; i++) {
    const next = merged[i];
    const gapMinutes = diffMinutes(currentMaxEnd, next.startUtc);
    const nextDuration = Math.max(0, diffMinutes(next.startUtc, next.endUtc));

    if (gapMinutes < BREAK_RESET_MINUTES) {
      currentShifts.push(next);
      currentDuration += nextDuration;
      if (next.endUtc.getTime() > currentMaxEnd.getTime()) {
        currentMaxEnd = next.endUtc;
      }
    } else {
      streaks.push({
        shifts: currentShifts,
        totalMinutes: currentDuration,
        exceedsLimit: currentDuration > MAX_STREAK_MINUTES,
      });
      currentShifts = [next];
      currentDuration = nextDuration;
      currentMaxEnd = next.endUtc;
    }
  }

  streaks.push({
    shifts: currentShifts,
    totalMinutes: currentDuration,
    exceedsLimit: currentDuration > MAX_STREAK_MINUTES,
  });

  const maxStreakMinutes = Math.max(...streaks.map((s) => s.totalMinutes), 0);
  const violating = streaks.find((s) => s.exceedsLimit);

  if (violating) {
    return {
      valid: false,
      maxStreakMinutes,
      streaks,
      reason: `Vi phạm quy tắc sức khỏe 5h/1.5h: chuỗi làm việc liên tục ${Math.round(violating.totalMinutes)} phút (> 300 phút).`,
    };
  }

  return {
    valid: true,
    maxStreakMinutes,
    streaks,
  };
}

/**
 * Helper for FR-14 reporting: kiểm tra xem một ngày có chạm trần 5 tiếng liên tục (>= 270p hoặc == 300p) hay không.
 */
export function hasReachedFiveHourCap(dayShifts: TimeRange[]): boolean {
  if (dayShifts.length === 0) return false;
  const sorted = [...dayShifts].sort((a, b) => a.startUtc.getTime() - b.startUtc.getTime());
  const first = sorted[0];
  const rest = sorted.slice(1);
  const result = evaluateHealthRule(rest, first);
  return result.maxStreakMinutes >= MAX_STREAK_MINUTES;
}
