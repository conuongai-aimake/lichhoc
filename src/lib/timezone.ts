import type { DurationPreset } from "@prisma/client";

export const VIETNAM_TIMEZONE = "Asia/Ho_Chi_Minh";

/**
 * FR-05: Tự động tính End_Date = Start_Date + Thời hạn gói (4W, 8W, 3M, 6M, 12M) chuẩn UTC.
 */
export function calculateEndDateUtc(startDateUtc: Date, preset: DurationPreset): Date {
  const end = new Date(startDateUtc.getTime());
  switch (preset) {
    case "W4":
      end.setUTCDate(end.getUTCDate() + 28);
      break;
    case "W8":
      end.setUTCDate(end.getUTCDate() + 56);
      break;
    case "M3":
      end.setUTCMonth(end.getUTCMonth() + 3);
      break;
    case "M6":
      end.setUTCMonth(end.getUTCMonth() + 6);
      break;
    case "M12":
      end.setUTCFullYear(end.getUTCFullYear() + 1);
      break;
  }
  return end;
}

/**
 * Format timestamp strictly in GMT+7 (Asia/Ho_Chi_Minh) for Admin Reports (Mục 3.6) & Calendar references.
 */
export function formatGmt7(date: Date | string | null | undefined): string {
  if (!date) return "—";
  const d = typeof date === "string" ? new Date(date) : date;
  return new Intl.DateTimeFormat("vi-VN", {
    timeZone: VIETNAM_TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(d) + " (GMT+7)";
}

export function formatInTimezone(date: Date | string, timezone: string): string {
  const d = typeof date === "string" ? new Date(date) : date;
  try {
    return new Intl.DateTimeFormat("vi-VN", {
      timeZone: timezone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).format(d);
  } catch {
    return formatGmt7(d);
  }
}

export function toCsvCell(value: string | number | boolean | null | undefined): string {
  const str = value === null || value === undefined ? "" : String(value);
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function buildCsv(headers: string[], rows: Array<Array<string | number | boolean | null | undefined>>): string {
  const bom = "\uFEFF"; // UTF-8 BOM so Excel opens Vietnamese characters cleanly
  const lines = [
    headers.map(toCsvCell).join(","),
    ...rows.map((r) => r.map(toCsvCell).join(",")),
  ];
  return bom + lines.join("\r\n");
}
