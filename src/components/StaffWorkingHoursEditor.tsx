"use client";

import { useEffect, useState } from "react";
import { Clock, Plus, Trash2, CheckCircle2, Coffee } from "lucide-react";

export interface RestBlockItem {
  dayOfWeek: number; // 0 = CN, 1 = T2 ... 6 = T7
  start: string;
  end: string;
  reason?: string;
}

export type WeeklyWorkingHoursMap = Record<string, Array<{ start: string; end: string }>>;

const DAYS_ORDER = [
  { key: "1", num: 1, label: "Thứ 2" },
  { key: "2", num: 2, label: "Thứ 3" },
  { key: "3", num: 3, label: "Thứ 4" },
  { key: "4", num: 4, label: "Thứ 5" },
  { key: "5", num: 5, label: "Thứ 6" },
  { key: "6", num: 6, label: "Thứ 7" },
  { key: "0", num: 0, label: "Chủ Nhật" },
];

const DEFAULT_WORKING_HOURS: WeeklyWorkingHoursMap = {
  "1": [{ start: "08:30", end: "21:30" }],
  "2": [{ start: "08:30", end: "21:30" }],
  "3": [{ start: "08:30", end: "21:30" }],
  "4": [{ start: "08:30", end: "21:30" }],
  "5": [{ start: "08:30", end: "21:30" }],
  "6": [{ start: "08:30", end: "18:00" }],
  "0": [],
};

interface StaffWorkingHoursEditorProps {
  staffId: string;
  staffName: string;
  initialWorkingHours?: WeeklyWorkingHoursMap | null;
  initialRestBlocks?: RestBlockItem[] | null;
  onSaved?: () => void;
}

/**
 * Component thiết lập khung giờ làm việc chuẩn trong tuần (bật/tắt ngày nghỉ)
 * và khung giờ KHÔNG làm việc / nghỉ bắt buộc mặc định (FR-02) cho Giảng viên.
 */
export function StaffWorkingHoursEditor({
  staffId,
  staffName,
  initialWorkingHours,
  initialRestBlocks,
  onSaved,
}: StaffWorkingHoursEditorProps) {
  const [workingHours, setWorkingHours] = useState<WeeklyWorkingHoursMap>(DEFAULT_WORKING_HOURS);
  const [restBlocks, setRestBlocks] = useState<RestBlockItem[]>([]);
  const [newDay, setNewDay] = useState<string>("all");
  const [newStart, setNewStart] = useState("12:00");
  const [newEnd, setNewEnd] = useState("13:30");
  const [newReason, setNewReason] = useState("Nghỉ trưa / Khung giờ không làm việc");
  const [saving, setSaving] = useState(false);
  const [statusMsg, setStatusMsg] = useState("");

  useEffect(() => {
    const hasCustom =
      initialWorkingHours &&
      typeof initialWorkingHours === "object" &&
      Object.keys(initialWorkingHours).length > 0;
    setWorkingHours(hasCustom ? { ...DEFAULT_WORKING_HOURS, ...initialWorkingHours } : DEFAULT_WORKING_HOURS);
    setRestBlocks(Array.isArray(initialRestBlocks) ? initialRestBlocks : []);
    setStatusMsg("");
  }, [staffId, initialWorkingHours, initialRestBlocks]);

  function toggleWorkDay(dayKey: string, enabled: boolean) {
    setWorkingHours((prev) => ({
      ...prev,
      [dayKey]: enabled ? [{ start: "08:30", end: "21:30" }] : [],
    }));
  }

  function updateDayTime(dayKey: string, field: "start" | "end", value: string) {
    setWorkingHours((prev) => {
      const current = prev[dayKey]?.[0] ?? { start: "08:30", end: "21:30" };
      return {
        ...prev,
        [dayKey]: [{ ...current, [field]: value }],
      };
    });
  }

  function addRestBlock() {
    if (!newStart || !newEnd || newStart >= newEnd) {
      setStatusMsg("⚠️ Giờ kết thúc khung nghỉ phải lớn hơn giờ bắt đầu.");
      return;
    }
    const targetDays = newDay === "all" ? [1, 2, 3, 4, 5, 6, 0] : [Number(newDay)];
    setRestBlocks((prev) => {
      const next = [...prev];
      for (const d of targetDays) {
        const dup = next.some((b) => b.dayOfWeek === d && b.start === newStart && b.end === newEnd);
        if (!dup) {
          next.push({
            dayOfWeek: d,
            start: newStart,
            end: newEnd,
            reason: newReason.trim() || "Khung giờ không làm việc",
          });
        }
      }
      return next;
    });
    setStatusMsg("");
  }

  function applyQuickLunchBreak() {
    setRestBlocks((prev) => {
      const next = [...prev];
      for (const d of [1, 2, 3, 4, 5, 6, 0]) {
        if (!next.some((b) => b.dayOfWeek === d && b.start === "12:00" && b.end === "13:30")) {
          next.push({ dayOfWeek: d, start: "12:00", end: "13:30", reason: "Nghỉ trưa bắt buộc" });
        }
      }
      return next;
    });
  }

  async function handleSave() {
    setSaving(true);
    setStatusMsg("");
    try {
      const res = await fetch("/api/staff/working-hours", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          staffId,
          weeklyWorkingHours: workingHours,
          mandatoryRestBlocks: restBlocks,
        }),
      });
      const data = await res.json();
      if (res.ok) {
        setStatusMsg(`✅ Đã lưu khung giờ làm việc & khung giờ không làm việc mặc định cho ${staffName}!`);
        onSaved?.();
      } else {
        setStatusMsg(`❌ ${data.error ?? "Không thể lưu cấu hình."}`);
      }
    } finally {
      setSaving(false);
    }
  }

  const dayLabel = (d: number) => DAYS_ORDER.find((x) => x.num === d)?.label ?? `Thứ ${d}`;

  return (
    <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="font-bold text-slate-900 text-sm flex items-center gap-1.5">
            <Clock className="h-4 w-4 text-indigo-600" />
            Thiết lập Khung giờ Làm việc &amp; Không làm việc mặc định — {staffName}
          </h3>
          <p className="text-[11px] text-slate-500">
            Hệ thống sẽ tự động loại bỏ các ngày nghỉ và khung giờ không làm việc này khi học viên đặt lịch hoặc dời lịch.
          </p>
        </div>
        <button
          type="button"
          onClick={handleSave}
          disabled={saving}
          className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-indigo-700 disabled:opacity-50"
        >
          <CheckCircle2 className="h-3.5 w-3.5" />
          {saving ? "Đang lưu..." : "Lưu cấu hình giờ"}
        </button>
      </div>

      {statusMsg && (
        <div className="rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-2 text-xs text-indigo-900">
          {statusMsg}
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        {/* A. Khung giờ làm việc mặc định theo ngày (tắt = không làm việc cả ngày) */}
        <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50/70 p-3">
          <div className="font-bold text-slate-800">
            1. Khung giờ mở nhận lịch theo ngày (Bỏ tích = Nghỉ cả ngày)
          </div>
          <div className="space-y-1.5">
            {DAYS_ORDER.map((day) => {
              const slots = workingHours[day.key] ?? [];
              const enabled = slots.length > 0;
              return (
                <div
                  key={day.key}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-white px-2.5 py-1.5 border border-slate-200"
                >
                  <label className="flex items-center gap-2 font-semibold text-slate-800 cursor-pointer w-24">
                    <input
                      type="checkbox"
                      checked={enabled}
                      onChange={(e) => toggleWorkDay(day.key, e.target.checked)}
                    />
                    {day.label}
                  </label>
                  {enabled ? (
                    <div className="flex items-center gap-1.5">
                      <input
                        type="time"
                        value={slots[0].start}
                        onChange={(e) => updateDayTime(day.key, "start", e.target.value)}
                        className="rounded border border-slate-300 px-2 py-1 text-xs"
                      />
                      <span className="text-slate-400">→</span>
                      <input
                        type="time"
                        value={slots[0].end}
                        onChange={(e) => updateDayTime(day.key, "end", e.target.value)}
                        className="rounded border border-slate-300 px-2 py-1 text-xs"
                      />
                    </div>
                  ) : (
                    <span className="rounded-full bg-rose-50 px-2.5 py-0.5 text-[11px] font-semibold text-rose-700">
                      Không làm việc cả ngày
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* B. Khung giờ không làm việc / giờ nghỉ bắt buộc cố định */}
        <div className="space-y-2.5 rounded-xl border border-slate-200 bg-slate-50/70 p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="font-bold text-slate-800">
              2. Khung giờ KHÔNG làm việc / Nghỉ bắt buộc ({restBlocks.length})
            </div>
            <button
              type="button"
              onClick={applyQuickLunchBreak}
              className="inline-flex items-center gap-1 rounded-lg border border-amber-300 bg-amber-50 px-2 py-1 text-[11px] font-semibold text-amber-800 hover:bg-amber-100"
            >
              <Coffee className="h-3 w-3" />
              + Nghỉ trưa 12:00–13:30 (T2–CN)
            </button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
            <select
              value={newDay}
              onChange={(e) => setNewDay(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-2 py-1.5"
            >
              <option value="all">Tất cả các ngày</option>
              {DAYS_ORDER.map((d) => (
                <option key={d.num} value={d.num}>
                  {d.label}
                </option>
              ))}
            </select>
            <input
              type="time"
              value={newStart}
              onChange={(e) => setNewStart(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-2 py-1.5"
            />
            <input
              type="time"
              value={newEnd}
              onChange={(e) => setNewEnd(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-2 py-1.5"
            />
            <button
              type="button"
              onClick={addRestBlock}
              className="inline-flex items-center justify-center gap-1 rounded-lg bg-slate-800 px-2.5 py-1.5 font-semibold text-white hover:bg-slate-900"
            >
              <Plus className="h-3.5 w-3.5" /> Thêm
            </button>
          </div>
          <input
            value={newReason}
            onChange={(e) => setNewReason(e.target.value)}
            placeholder="Lý do (VD: Nghỉ trưa, Họp cố định tối T4...)"
            className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
          />

          <div className="max-h-52 overflow-y-auto space-y-1.5 pt-1">
            {restBlocks.length === 0 ? (
              <p className="py-4 text-center text-[11px] text-slate-400">
                Chưa có khung giờ nghỉ bắt buộc nào. Thêm ở trên hoặc bấm &ldquo;+ Nghỉ trưa 12:00–13:30&rdquo;.
              </p>
            ) : (
              restBlocks.map((b, idx) => (
                <div
                  key={`${b.dayOfWeek}-${b.start}-${b.end}-${idx}`}
                  className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5"
                >
                  <div>
                    <span className="font-bold text-slate-800">{dayLabel(b.dayOfWeek)}</span>{" "}
                    <span className="font-semibold text-rose-700">
                      {b.start} – {b.end}
                    </span>
                    {b.reason && <span className="text-slate-500"> • {b.reason}</span>}
                  </div>
                  <button
                    type="button"
                    onClick={() => setRestBlocks((prev) => prev.filter((_, i) => i !== idx))}
                    className="rounded p-1 text-rose-600 hover:bg-rose-50"
                    title="Xóa khung nghỉ"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
