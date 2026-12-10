"use client";

import { useEffect, useMemo, useState } from "react";
import {
  Download,
  Clock,
  Users,
  GraduationCap,
  AlertCircle,
  Table2,
  CalendarRange,
  CalendarDays,
  AlertTriangle,
  X,
} from "lucide-react";
import { SharedCalendarBanner } from "@/components/SharedCalendarBanner";
import { StudentSessionsManager } from "@/components/StudentSessionsManager";

type ViewMode = "sessions" | "weekly" | "monthly" | "table";
type ReportType = "staff-hours" | "student-progress" | "reschedule-gaps";

interface CalendarGridItem {
  id: string;
  title: string;
  category: "ONE_ON_ONE" | "GROUP_RECURRING" | "COHORT_EVENT" | "MANDATORY_REST" | "OTHER_MODULE";
  dateKeyGmt7: string;
  startHourGmt7: number;
  endHourGmt7: number;
  startTimeLabel: string;
  endTimeLabel: string;
  staffNames: string[];
  zoomLabel: string | null;
  zoomTier: number | null;
  attendanceStatus?: string;
  overtimeMinutes?: number;
  overtimeOverlapAlert?: boolean;
}

const HOURS = Array.from({ length: 17 }, (_, i) => i + 7); // 07:00 .. 23:00
const DAY_LABELS = ["T2", "T3", "T4", "T5", "T6", "T7", "CN"];

function getMondayGmt7(baseDate: Date): Date {
  const gmt7 = new Date(baseDate.getTime() + 7 * 3_600_000);
  const day = gmt7.getUTCDay();
  const diff = day === 0 ? -6 : 1 - day;
  gmt7.setUTCDate(gmt7.getUTCDate() + diff);
  return new Date(Date.UTC(gmt7.getUTCFullYear(), gmt7.getUTCMonth(), gmt7.getUTCDate()));
}

function formatYmd(d: Date): string {
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`;
}

function categoryStyle(cat: CalendarGridItem["category"]): string {
  switch (cat) {
    case "ONE_ON_ONE":
      return "bg-sky-100 border-sky-400 text-sky-900";
    case "GROUP_RECURRING":
      return "bg-emerald-100 border-emerald-400 text-emerald-900";
    case "COHORT_EVENT":
      return "bg-orange-100 border-orange-500 text-orange-950";
    case "MANDATORY_REST":
      return "bg-slate-200/80 border-slate-400 text-slate-700 [background-image:repeating-linear-gradient(45deg,transparent,transparent_6px,rgba(148,163,184,0.35)_6px,rgba(148,163,184,0.35)_12px)]";
    default:
      return "bg-purple-100 border-purple-400 text-purple-900";
  }
}

export default function ReportsPage() {
  const [viewMode, setViewMode] = useState<ViewMode>("weekly");
  const [type, setType] = useState<ReportType>("staff-hours");
  const [rows, setRows] = useState<Array<Record<string, unknown>>>([]);
  const [loading, setLoading] = useState(false);

  // Calendar Grid state (GMT+7)
  const [calendarItems, setCalendarItems] = useState<CalendarGridItem[]>([]);
  const [dailyAlerts, setDailyAlerts] = useState<
    Record<string, { fiveHourCapAlert: boolean; zoomShortageAlert: boolean }>
  >({});
  const [staffOptions, setStaffOptions] = useState<Array<{ id: string; fullName: string }>>([]);
  const [zoomOptions, setZoomOptions] = useState<
    Array<{ id: string; label: string; capacityTier: number }>
  >([]);
  const [filterStaffId, setFilterStaffId] = useState("");
  const [filterZoomId, setFilterZoomId] = useState("");
  const [filterZoomTier, setFilterZoomTier] = useState("");
  const [selectedDayKey, setSelectedDayKey] = useState<string | null>(null);
  const [mobileDayIdx, setMobileDayIdx] = useState(0);
  const [weekOffset, setWeekOffset] = useState(0);
  const [monthOffset, setMonthOffset] = useState(0);

  const weekDays = useMemo(() => {
    const baseMonday = getMondayGmt7(new Date());
    const monday = new Date(baseMonday.getTime() + weekOffset * 7 * 86_400_000);
    return Array.from({ length: 7 }, (_, i) => {
      const d = new Date(monday.getTime() + i * 86_400_000);
      return {
        label: DAY_LABELS[i],
        dateKey: formatYmd(d),
        shortDate: `${d.getUTCDate()}/${d.getUTCMonth() + 1}`,
      };
    });
  }, [weekOffset]);

  const { monthDays, monthTitle } = useMemo(() => {
    const nowGmt7 = new Date(Date.now() + 7 * 3_600_000);
    const targetMonthDate = new Date(
      Date.UTC(nowGmt7.getUTCFullYear(), nowGmt7.getUTCMonth() + monthOffset, 1)
    );
    const y = targetMonthDate.getUTCFullYear();
    const m = targetMonthDate.getUTCMonth();
    const totalDays = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
    return {
      monthTitle: `Tháng ${m + 1}/${y}`,
      monthDays: Array.from({ length: totalDays }, (_, i) => {
        const d = new Date(Date.UTC(y, m, i + 1));
        return { dayNum: i + 1, dateKey: formatYmd(d) };
      }),
    };
  }, [monthOffset]);

  useEffect(() => {
    if (viewMode === "sessions") return;
    if (viewMode === "table") {
      setLoading(true);
      fetch(`/api/reports?type=${type}`)
        .then((r) => r.json())
        .then((data) => setRows(data.rows ?? []))
        .catch(() => setRows([]))
        .finally(() => setLoading(false));
    } else {
      setLoading(true);
      const qs = new URLSearchParams();
      if (viewMode === "weekly") {
        qs.set("startDate", weekDays[0].dateKey);
        qs.set("endDate", weekDays[6].dateKey);
      } else {
        qs.set("startDate", monthDays[0].dateKey);
        qs.set("endDate", monthDays[monthDays.length - 1].dateKey);
      }
      if (filterStaffId) qs.set("staffId", filterStaffId);
      if (filterZoomId) qs.set("zoomId", filterZoomId);
      if (filterZoomTier) qs.set("zoomTier", filterZoomTier);

      fetch(`/api/reports/calendar?${qs.toString()}`)
        .then((r) => r.json())
        .then((data) => {
          setCalendarItems(data.items ?? []);
          setDailyAlerts(data.dailyAlerts ?? {});
          if (data.filters?.staff) setStaffOptions(data.filters.staff);
          if (data.filters?.zoomRooms) setZoomOptions(data.filters.zoomRooms);
        })
        .catch(() => setCalendarItems([]))
        .finally(() => setLoading(false));
    }
  }, [viewMode, type, filterStaffId, filterZoomId, filterZoomTier, weekDays, monthDays]);

  const selectedDayItems = selectedDayKey
    ? calendarItems.filter((it) => it.dateKeyGmt7 === selectedDayKey)
    : [];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Báo Cáo &amp; Điều Phối Trực Quan</h1>
          <p className="text-sm text-slate-500 flex items-center gap-1.5 mt-0.5">
            <Clock className="h-4 w-4 text-indigo-600" />
            Múi giờ cố định: <strong>Asia/Ho_Chi_Minh (GMT+7)</strong> • Planned vs Actual Hours
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex rounded-xl border border-slate-200 bg-white p-1">
            {[
              { id: "sessions", label: "Lịch Học viên", icon: GraduationCap },
              { id: "weekly", label: "Lịch Tuần", icon: CalendarRange },
              { id: "monthly", label: "Lịch Tháng", icon: CalendarDays },
              { id: "table", label: "Bảng & Excel", icon: Table2 },
            ].map((m) => {
              const Icon = m.icon;
              return (
                <button
                  key={m.id}
                  onClick={() => setViewMode(m.id as ViewMode)}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                    viewMode === m.id
                      ? "bg-indigo-600 text-white"
                      : "text-slate-600 hover:bg-slate-100"
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {m.label}
                </button>
              );
            })}
          </div>

          <a
            href={`/api/reports?type=${type}&format=csv`}
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white shadow-sm hover:bg-emerald-700"
          >
            <Download className="h-4 w-4" />
            Xuất CSV (GMT+7)
          </a>
        </div>
      </div>

      {viewMode === "sessions" && <StudentSessionsManager />}

      {viewMode !== "table" && viewMode !== "sessions" && (
        <>
          <SharedCalendarBanner />
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2.5 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={filterStaffId}
                onChange={(e) => setFilterStaffId(e.target.value)}
                className="rounded-lg border border-slate-300 px-3 py-1.5"
              >
                <option value="">Toàn bộ Giảng viên</option>
                {staffOptions.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.fullName}
                  </option>
                ))}
              </select>

              <select
                value={filterZoomId}
                onChange={(e) => setFilterZoomId(e.target.value)}
                className="rounded-lg border border-slate-300 px-3 py-1.5"
              >
                <option value="">Tất cả phòng One Zoom</option>
                {zoomOptions.map((z) => (
                  <option key={z.id} value={z.id}>
                    {z.label}
                  </option>
                ))}
              </select>

              <select
                value={filterZoomTier}
                onChange={(e) => setFilterZoomTier(e.target.value)}
                className="rounded-lg border border-slate-300 px-3 py-1.5"
              >
                <option value="">Mọi sức chứa Zoom</option>
                <option value="100">Phòng &lt;100</option>
                <option value="300">Phòng 300</option>
                <option value="500">Phòng 500</option>
              </select>
            </div>

            {viewMode === "weekly" ? (
              <div className="flex items-center gap-1.5">
                <button
                  onClick={() => setWeekOffset((w) => w - 1)}
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-semibold text-slate-700 hover:bg-slate-50"
                >
                  ← Tuần trước
                </button>
                <button
                  onClick={() => setWeekOffset(0)}
                  className="rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1.5 font-semibold text-indigo-700"
                >
                  {weekDays[0].shortDate} – {weekDays[6].shortDate}
                </button>
                <button
                  onClick={() => setWeekOffset((w) => w + 1)}
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Tuần sau →
                </button>
              </div>
            ) : (
              <div className="flex items-center gap-1.5">
                <button
                  onClick={() => {
                    setSelectedDayKey(null);
                    setMonthOffset((m) => m - 1);
                  }}
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-semibold text-slate-700 hover:bg-slate-50"
                >
                  ← Tháng trước
                </button>
                <button
                  onClick={() => {
                    setSelectedDayKey(null);
                    setMonthOffset(0);
                  }}
                  className="rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-1.5 font-bold text-indigo-700"
                >
                  {monthTitle}
                </button>
                <button
                  onClick={() => {
                    setSelectedDayKey(null);
                    setMonthOffset((m) => m + 1);
                  }}
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Tháng sau →
                </button>
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-3 text-[11px] font-medium">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-3 w-3 rounded bg-sky-200 border border-sky-500" /> 1:1 Coaching
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-3 w-3 rounded bg-emerald-200 border border-emerald-500" /> Group Coaching
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-3 w-3 rounded bg-orange-200 border border-orange-500" /> Sự kiện Cộng đồng / Pro / Elite
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-3 w-3 rounded bg-purple-200 border border-purple-500" /> Lịch bận khác / Google Calendar
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-3 w-3 rounded bg-slate-300 border border-slate-500" /> Giờ nghỉ bắt buộc 1,5h
            </span>
          </div>
          </div>
        </>
      )}

      {viewMode === "weekly" && (
        <>
          {/* Mobile Day-by-Day Swipe / Agenda List (< md) */}
          <div className="md:hidden space-y-3">
            <div className="flex gap-1.5 overflow-x-auto pb-1">
              {weekDays.map((d, idx) => (
                <button
                  key={d.dateKey}
                  onClick={() => setMobileDayIdx(idx)}
                  className={`shrink-0 rounded-xl px-3 py-2 text-xs font-bold ${
                    mobileDayIdx === idx
                      ? "bg-indigo-600 text-white"
                      : "bg-white border border-slate-200 text-slate-700"
                  }`}
                >
                  {d.label} ({d.shortDate})
                </button>
              ))}
            </div>
            <div className="space-y-2">
              {calendarItems
                .filter((it) => it.dateKeyGmt7 === weekDays[mobileDayIdx]?.dateKey)
                .map((it) => (
                  <div key={it.id} className={`rounded-xl border p-3 text-xs ${categoryStyle(it.category)}`}>
                    <div className="font-bold">
                      {it.startTimeLabel} – {it.endTimeLabel} • {it.title}
                    </div>
                    <div className="mt-1 opacity-80">
                      {it.zoomLabel ?? "Không dùng Zoom"} {it.overtimeMinutes ? `• Overtime +${it.overtimeMinutes}p` : ""}
                    </div>
                  </div>
                ))}
            </div>
          </div>

          {/* Desktop 7-Column Weekly Grid (07:00 - 23:00) */}
          <div className="hidden md:block overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-sm">
            <div className="min-w-[840px]">
              <div className="grid grid-cols-8 border-b border-slate-200 bg-slate-50 text-xs font-bold text-slate-700">
                <div className="p-3 text-center">Giờ (GMT+7)</div>
                {weekDays.map((d) => {
                  const alert = dailyAlerts[d.dateKey];
                  return (
                    <div key={d.dateKey} className="border-l border-slate-200 p-3 text-center">
                      <div>
                        {d.label} ({d.shortDate})
                      </div>
                      {(alert?.fiveHourCapAlert || alert?.zoomShortageAlert) && (
                        <div className="mt-1 inline-flex items-center gap-1 rounded bg-rose-100 px-1.5 py-0.5 text-[10px] text-rose-700">
                          <AlertTriangle className="h-3 w-3" /> Cảnh báo
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              <div className="divide-y divide-slate-100">
                {HOURS.map((hour) => (
                  <div key={hour} className="grid grid-cols-8 min-h-[48px] text-[11px]">
                    <div className="p-2 text-center font-semibold text-slate-500 bg-slate-50/50">
                      {String(hour).padStart(2, "0")}:00
                    </div>
                    {weekDays.map((d) => {
                      const slotItems = calendarItems.filter(
                        (it) =>
                          it.dateKeyGmt7 === d.dateKey &&
                          Math.floor(it.startHourGmt7) === hour
                      );
                      return (
                        <div key={d.dateKey} className="border-l border-slate-100 p-1 space-y-1">
                          {slotItems.map((it) => (
                            <div
                              key={it.id}
                              onClick={() => setSelectedDayKey(d.dateKey)}
                              className={`cursor-pointer rounded-md border px-1.5 py-1 leading-tight ${categoryStyle(it.category)}`}
                            >
                              <div className="font-bold truncate">
                                {it.startTimeLabel} {it.title}
                              </div>
                              {it.overtimeOverlapAlert && (
                                <div className="text-[10px] font-bold text-rose-700">⚠ Đè ca / Overtime</div>
                              )}
                            </div>
                          ))}
                        </div>
                      );
                    })}
                  </div>
                ))}
              </div>
            </div>
          </div>
        </>
      )}

      {viewMode === "monthly" && (
        <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-7 gap-2">
          {monthDays.map((day) => {
            const dayItems = calendarItems.filter(
              (it) => it.dateKeyGmt7 === day.dateKey && it.category !== "MANDATORY_REST"
            );
            const oneOnOneCount = dayItems.filter((i) => i.category === "ONE_ON_ONE").length;
            const groupCount = dayItems.filter((i) => i.category === "GROUP_RECURRING").length;
            const cohortCount = dayItems.filter((i) => i.category === "COHORT_EVENT").length;
            const alert = dailyAlerts[day.dateKey];
            const hasRedAlert = Boolean(alert?.fiveHourCapAlert || alert?.zoomShortageAlert);

            return (
              <button
                key={day.dateKey}
                onClick={() => setSelectedDayKey(day.dateKey)}
                className={`min-h-[104px] rounded-2xl border p-3 text-left transition hover:shadow-md ${
                  hasRedAlert
                    ? "border-rose-400 bg-rose-50/70"
                    : "border-slate-200 bg-white hover:border-indigo-300"
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-sm font-bold text-slate-900">Ngày {day.dayNum}</span>
                  {hasRedAlert && <AlertTriangle className="h-4 w-4 text-rose-600" />}
                </div>
                <div className="mt-2 space-y-1 text-[11px]">
                  {oneOnOneCount > 0 && (
                    <div className="rounded bg-sky-50 px-1.5 py-0.5 font-semibold text-sky-800">
                      {oneOnOneCount} ca 1:1
                    </div>
                  )}
                  {groupCount > 0 && (
                    <div className="rounded bg-emerald-50 px-1.5 py-0.5 font-semibold text-emerald-800">
                      {groupCount} Group
                    </div>
                  )}
                  {cohortCount > 0 && (
                    <div className="rounded bg-orange-50 px-1.5 py-0.5 font-semibold text-orange-800">
                      {cohortCount} Sự kiện
                    </div>
                  )}
                  {dayItems.length === 0 && <div className="text-slate-400">Trống</div>}
                </div>
              </button>
            );
          })}
        </div>
      )}

      {selectedDayKey && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
          <div className="w-full max-w-lg rounded-2xl bg-white p-5 shadow-xl space-y-3">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="font-bold text-slate-900">Chi tiết lịch ngày {selectedDayKey} (GMT+7)</h3>
              <button onClick={() => setSelectedDayKey(null)} className="text-slate-500 hover:text-slate-900">
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="max-h-80 overflow-y-auto space-y-2">
              {selectedDayItems.length === 0 ? (
                <p className="text-sm text-slate-500 py-4">Không có sự kiện nào trong ngày này.</p>
              ) : (
                selectedDayItems.map((it) => (
                  <div key={it.id} className={`rounded-xl border p-3 text-xs ${categoryStyle(it.category)}`}>
                    <div className="font-bold">
                      {it.startTimeLabel} – {it.endTimeLabel} • {it.title}
                    </div>
                    <div className="mt-1 opacity-90">
                      {it.staffNames.length > 0 ? `GV: ${it.staffNames.join(", ")} • ` : ""}
                      {it.zoomLabel ?? "Không dùng Zoom"}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {viewMode === "table" && (
        <>
          <div className="flex flex-wrap gap-2">
            {[
              { id: "staff-hours", label: "FR-14: Giờ Kế hoạch vs Thực tế (Overtime)", icon: Users },
              { id: "student-progress", label: "FR-15: Tiến độ & Lịch học Học viên", icon: GraduationCap },
              { id: "reschedule-gaps", label: "FR-16: Lịch hủy & Trống lịch", icon: AlertCircle },
            ].map((tab) => {
              const Icon = tab.icon;
              return (
                <button
                  key={tab.id}
                  onClick={() => setType(tab.id as ReportType)}
                  className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold transition ${
                    type === tab.id
                      ? "bg-slate-900 text-white"
                      : "border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {tab.label}
                </button>
              );
            })}
          </div>

          <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-sm">
            {loading ? (
              <div className="p-8 text-sm text-slate-500">Đang tổng hợp báo cáo theo GMT+7...</div>
            ) : rows.length === 0 ? (
              <div className="p-8 text-sm text-slate-500">Chưa có dữ liệu báo cáo cho phân hệ này.</div>
            ) : (
              <table className="min-w-full divide-y divide-slate-200 text-xs">
                <thead className="bg-slate-50">
                  <tr>
                    {Object.keys(rows[0]).map((col) => (
                      <th
                        key={col}
                        className="px-4 py-3 text-left font-bold uppercase tracking-wider text-slate-600"
                      >
                        {col}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {rows.map((row, idx) => (
                    <tr key={idx} className="hover:bg-slate-50">
                      {Object.values(row).map((val, cIdx) => (
                        <td key={cIdx} className="whitespace-nowrap px-4 py-3 text-slate-700">
                          {String(val ?? "—")}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </>
      )}
    </div>
  );
}
