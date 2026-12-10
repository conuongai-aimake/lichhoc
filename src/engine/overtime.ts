import { evaluateHealthRule } from "./health-rule";
import type { TimeRange } from "./types";

export interface OvertimeImpactInput {
  plannedStartUtc: Date;
  plannedEndUtc: Date;
  actualEndUtc: Date;
  /** Các ca khác trong cùng ngày của nhân sự (không bao gồm ca đang xác nhận) */
  otherSameDayShifts: TimeRange[];
}

export interface OvertimeImpactResult {
  plannedDurationMinutes: number;
  actualDurationMinutes: number;
  overtimeMinutes: number;
  overlapsNextSession: boolean;
  violatesHealthRule: boolean;
  hasOverlapAlert: boolean;
  alertMessages: string[];
}

/**
 * SRS v1.1 (Mục 4B): Tính thời lượng thực tế, Overtime và phát hiện cảnh báo đỏ:
 * 1. Đè lên giờ bắt đầu của ca kế tiếp (Overlap Alert).
 * 2. Vi phạm khoảng nghỉ bắt buộc 1,5 tiếng sau 5 tiếng làm việc liên tục (5h / 1.5h Rule).
 */
export function evaluateOvertimeImpact(input: OvertimeImpactInput): OvertimeImpactResult {
  const { plannedStartUtc, plannedEndUtc, actualEndUtc, otherSameDayShifts } = input;

  const plannedDurationMinutes = Math.max(
    0,
    Math.round((plannedEndUtc.getTime() - plannedStartUtc.getTime()) / 60_000)
  );
  const actualDurationMinutes = Math.max(
    0,
    Math.round((actualEndUtc.getTime() - plannedStartUtc.getTime()) / 60_000)
  );
  const overtimeMinutes = Math.max(0, actualDurationMinutes - plannedDurationMinutes);

  const alertMessages: string[] = [];

  // 1. Check overlap with any subsequent shift on the same day
  const overlappedShifts = otherSameDayShifts.filter(
    (s) =>
      s.startUtc.getTime() >= plannedStartUtc.getTime() &&
      actualEndUtc.getTime() > s.startUtc.getTime()
  );
  const overlapsNextSession = overlappedShifts.length > 0;
  if (overlapsNextSession) {
    alertMessages.push(
      `Cảnh báo đè ca kế tiếp: Phiên kéo dài (+${overtimeMinutes} phút) lấn sang giờ bắt đầu của ${overlappedShifts.length} ca tiếp theo. Cần Admin điều phối hỗ trợ ca sau.`
    );
  }

  // 2. Check 5h / 1.5h health rule with actual end time
  const health = evaluateHealthRule(otherSameDayShifts, {
    startUtc: plannedStartUtc,
    endUtc: actualEndUtc,
  });
  const violatesHealthRule = !health.valid;
  if (violatesHealthRule && health.reason) {
    alertMessages.push(
      `Cảnh báo vi phạm nghỉ 1,5h / trần 5h: ${health.reason}`
    );
  }

  return {
    plannedDurationMinutes,
    actualDurationMinutes,
    overtimeMinutes,
    overlapsNextSession,
    violatesHealthRule,
    hasOverlapAlert: overlapsNextSession || violatesHealthRule,
    alertMessages,
  };
}
