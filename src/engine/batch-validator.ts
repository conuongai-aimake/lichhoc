export interface BatchSessionSelection {
  sequenceOrder: number;
  startUtc: Date;
  endUtc: Date;
}

export interface BatchValidationRules {
  expectedTotalSessions: number;
  startDateUtc: Date;
  endDateUtc: Date;
  maxSessionsPerWeek: number;
  minHoursBetweenSessions: number;
}

export interface BatchValidationResult {
  valid: boolean;
  errors: string[];
}

/**
 * Compute ISO calendar week key (YYYY-Www) in GMT+7 (Asia/Ho_Chi_Minh) so Vietnamese weekly limits align cleanly.
 */
export function getCalendarWeekKeyGmt7(dateUtc: Date): string {
  const gmt7Ms = dateUtc.getTime() + 7 * 60 * 60 * 1000;
  const d = new Date(gmt7Ms);
  const temp = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const dayNum = temp.getUTCDay() || 7;
  temp.setUTCDate(temp.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(temp.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((temp.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7);
  return `${temp.getUTCFullYear()}-W${String(weekNo).padStart(2, "0")}`;
}

/**
 * SRS FR-07: Kiểm tra ràng buộc Đặt lịch trọn gói ngay từ đầu (Upfront Batch Booking)
 * - Bắt buộc chọn đầy đủ N buổi từ Buổi 1 -> Buổi N.
 * - Buổi k+1 bắt đầu > kết thúc Buổi k + min_hours_between_sessions.
 * - Buổi 1 >= startDate, Buổi N kết thúc <= endDate.
 * - Tổng số buổi trong cùng 1 tuần dương lịch <= max_sessions_per_week.
 */
export function validateUpfrontBatchBooking(
  selections: BatchSessionSelection[],
  rules: BatchValidationRules
): BatchValidationResult {
  const errors: string[] = [];

  if (selections.length !== rules.expectedTotalSessions) {
    errors.push(
      `Bạn phải chọn đủ toàn bộ ${rules.expectedTotalSessions} buổi học trước khi xác nhận (hiện mới chọn ${selections.length}/${rules.expectedTotalSessions}).`
    );
  }

  const sorted = [...selections].sort((a, b) => a.sequenceOrder - b.sequenceOrder);

  // Verify sequence continuity 1..N
  for (let i = 0; i < sorted.length; i++) {
    const expectedOrder = i + 1;
    if (sorted[i].sequenceOrder !== expectedOrder) {
      errors.push(`Thiếu hoặc sai thứ tự Buổi ${expectedOrder}.`);
    }
    if (sorted[i].endUtc.getTime() <= sorted[i].startUtc.getTime()) {
      errors.push(`Buổi ${sorted[i].sequenceOrder} có giờ kết thúc phải sau giờ bắt đầu.`);
    }
    if (sorted[i].startUtc.getTime() < rules.startDateUtc.getTime()) {
      errors.push(`Buổi ${sorted[i].sequenceOrder} không được diễn ra trước ngày bắt đầu gói.`);
    }
    if (sorted[i].endUtc.getTime() > rules.endDateUtc.getTime()) {
      errors.push(`Buổi ${sorted[i].sequenceOrder} vượt quá ngày kết thúc gói (End_Date).`);
    }
  }

  // Verify sequential ordering & minimum gap between consecutive sessions
  const minGapMs = rules.minHoursBetweenSessions * 60 * 60 * 1000;
  for (let i = 0; i < sorted.length - 1; i++) {
    const curr = sorted[i];
    const next = sorted[i + 1];
    const gapMs = next.startUtc.getTime() - curr.endUtc.getTime();

    if (minGapMs === 0 ? gapMs <= 0 : gapMs < minGapMs) {
      errors.push(
        `Buổi ${next.sequenceOrder} phải bắt đầu sau khi Buổi ${curr.sequenceOrder} kết thúc ít nhất ${rules.minHoursBetweenSessions} giờ.`
      );
    }
  }

  // Verify max_sessions_per_week
  const weekCounts = new Map<string, number>();
  for (const s of sorted) {
    const weekKey = getCalendarWeekKeyGmt7(s.startUtc);
    const nextCount = (weekCounts.get(weekKey) ?? 0) + 1;
    weekCounts.set(weekKey, nextCount);
    if (nextCount > rules.maxSessionsPerWeek) {
      errors.push(
        `Tuần ${weekKey} vượt quá mật độ tối đa ${rules.maxSessionsPerWeek} buổi/tuần của gói.`
      );
    }
  }

  return {
    valid: errors.length === 0,
    errors,
  };
}
