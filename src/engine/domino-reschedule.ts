import { validateUpfrontBatchBooking, type BatchSessionSelection } from "./batch-validator";

const RESCHEDULE_CUTOFF_HOURS = 24;

export interface RescheduleSessionSnapshot {
  id: string;
  sequenceOrder: number;
  startUtc: Date;
  endUtc: Date;
}

export interface DominoCheckInput {
  nowUtc: Date;
  allSessions: RescheduleSessionSnapshot[];
  targetSessionId: string;
  proposedStartUtc: Date;
  proposedEndUtc: Date;
  subsequentProposedSlots?: BatchSessionSelection[];
  startDateUtc: Date;
  endDateUtc: Date;
  maxSessionsPerWeek: number;
  minHoursBetweenSessions: number;
  rescheduleUsedCount: number;
  freeRescheduleLimit: number;
  paidRescheduleApproved: boolean;
  defaultFeeVnd: number;
  isOperatorOverride?: boolean;
}

export interface DominoCheckResult {
  allowed: boolean;
  requiresDominoReschedule: boolean;
  affectedSequenceOrders: number[];
  isPaidReschedule: boolean;
  requiresFeePayment: boolean;
  feeAmount: number;
  errors: string[];
}

/**
 * SRS FR-08, FR-09, FR-10: Kiểm tra điều kiện dời lịch 24h, Quy tắc Domino (Cách 1), và Hạn mức/Thu phí.
 */
export function evaluateDominoReschedule(input: DominoCheckInput): DominoCheckResult {
  const errors: string[] = [];
  const sorted = [...input.allSessions].sort((a, b) => a.sequenceOrder - b.sequenceOrder);
  const targetIdx = sorted.findIndex((s) => s.id === input.targetSessionId);

  if (targetIdx === -1) {
    return {
      allowed: false,
      requiresDominoReschedule: false,
      affectedSequenceOrders: [],
      isPaidReschedule: false,
      requiresFeePayment: false,
      feeAmount: 0,
      errors: ["Không tìm thấy buổi học cần dời."],
    };
  }

  const target = sorted[targetIdx];

  // FR-08: 24-hour cutoff check
  const cutoffMs = target.startUtc.getTime() - RESCHEDULE_CUTOFF_HOURS * 60 * 60 * 1000;
  if (!input.isOperatorOverride && input.nowUtc.getTime() > cutoffMs) {
    errors.push(
      "Đã quá hạn tự dời lịch (dưới 24 giờ trước giờ học). Vui lòng liên hệ nhân viên CSKH để được hỗ trợ."
    );
  }

  // FR-10: Free quota (default 2) & Paid reschedule check
  const isPaidReschedule = input.rescheduleUsedCount >= input.freeRescheduleLimit;
  const feeAmount = isPaidReschedule ? input.defaultFeeVnd : 0;
  const requiresFeePayment =
    isPaidReschedule && !input.paidRescheduleApproved && !input.isOperatorOverride;

  if (requiresFeePayment) {
    errors.push(
      `Bạn đã sử dụng hết ${input.freeRescheduleLimit} lượt đổi lịch miễn phí. Cần thanh toán phí ${feeAmount.toLocaleString("vi-VN")} VND hoặc chờ CSKH xác nhận đã thu phí.`
    );
  }

  // Check if previous session (k-1) constraint is respected
  const minGapMs = input.minHoursBetweenSessions * 60 * 60 * 1000;
  if (targetIdx > 0) {
    const prev = sorted[targetIdx - 1];
    const gapFromPrev = input.proposedStartUtc.getTime() - prev.endUtc.getTime();
    if (minGapMs === 0 ? gapFromPrev <= 0 : gapFromPrev < minGapMs) {
      errors.push(
        `Thời gian mới của Buổi ${target.sequenceOrder} phải nằm sau Buổi ${prev.sequenceOrder} ít nhất ${input.minHoursBetweenSessions} giờ.`
      );
    }
  }

  // FR-09: Domino check against session k+1
  const nextSession = targetIdx < sorted.length - 1 ? sorted[targetIdx + 1] : undefined;
  let requiresDominoReschedule = false;
  let affectedSequenceOrders: number[] = [target.sequenceOrder];

  if (nextSession) {
    const gapToNext = nextSession.startUtc.getTime() - input.proposedEndUtc.getTime();
    if (minGapMs === 0 ? gapToNext <= 0 : gapToNext < minGapMs) {
      requiresDominoReschedule = true;
      affectedSequenceOrders = sorted.slice(targetIdx).map((s) => s.sequenceOrder);
    }
  }

  // Build full resulting schedule to validate order, max_sessions_per_week, and End_Date
  const resultingSchedule: BatchSessionSelection[] = [];
  for (let i = 0; i < sorted.length; i++) {
    const s = sorted[i];
    if (i < targetIdx) {
      resultingSchedule.push({
        sequenceOrder: s.sequenceOrder,
        startUtc: s.startUtc,
        endUtc: s.endUtc,
      });
    } else if (i === targetIdx) {
      resultingSchedule.push({
        sequenceOrder: s.sequenceOrder,
        startUtc: input.proposedStartUtc,
        endUtc: input.proposedEndUtc,
      });
    } else if (requiresDominoReschedule) {
      const replacement = input.subsequentProposedSlots?.find(
        (p) => p.sequenceOrder === s.sequenceOrder
      );
      if (!replacement) {
        errors.push(
          `Quy tắc Domino: vì mốc mới của Buổi ${target.sequenceOrder} vượt/trùng Buổi ${nextSession?.sequenceOrder}, bạn bắt buộc phải chọn lại lịch mới cho Buổi ${s.sequenceOrder}.`
        );
      } else {
        resultingSchedule.push(replacement);
      }
    } else {
      resultingSchedule.push({
        sequenceOrder: s.sequenceOrder,
        startUtc: s.startUtc,
        endUtc: s.endUtc,
      });
    }
  }

  if (resultingSchedule.length === sorted.length) {
    const batchValidation = validateUpfrontBatchBooking(resultingSchedule, {
      expectedTotalSessions: sorted.length,
      startDateUtc: input.startDateUtc,
      endDateUtc: input.endDateUtc,
      maxSessionsPerWeek: input.maxSessionsPerWeek,
      minHoursBetweenSessions: input.minHoursBetweenSessions,
    });
    if (!batchValidation.valid) {
      errors.push(...batchValidation.errors);
    }
  }

  return {
    allowed: errors.length === 0,
    requiresDominoReschedule,
    affectedSequenceOrders,
    isPaidReschedule,
    requiresFeePayment,
    feeAmount,
    errors,
  };
}
