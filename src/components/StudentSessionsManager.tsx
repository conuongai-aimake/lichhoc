"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Search,
  Pencil,
  RefreshCw,
  Trash2,
  Video,
  CheckCircle2,
  X,
  CalendarClock,
} from "lucide-react";

interface SlotOption {
  startUtc: string;
  endUtc: string;
  zoomId?: string | null;
  zoomLabel?: string;
  masterEventId?: string | null;
  assignments?: Array<{
    taskId: string;
    staffId: string;
    staffName: string;
    startUtc: string;
    endUtc: string;
  }>;
}

interface ManagedSession {
  id: string;
  sequenceOrder: number;
  title: string;
  sessionMode: string;
  startTimeUtc: string | null;
  endTimeUtc: string | null;
  attendanceStatus: string;
  zoom: { id: string; label: string; meetingUrl: string; passcode: string } | null;
  enrollment: {
    id: string;
    startDate: string;
    endDate: string;
    magicToken: string;
    rescheduleUsedCount: number;
    student: { id: string; fullName: string; email: string; phoneZalo: string };
    template: {
      id: string;
      name: string;
      tier: string;
      maxSessionsPerWeek: number;
      minHoursBetweenSessions: number;
      freeRescheduleLimit: number;
    };
    bookedSessions: Array<{
      id: string;
      sequenceOrder: number;
      title: string;
      sessionMode: string;
      startTimeUtc: string | null;
      endTimeUtc: string | null;
    }>;
  };
  assignments: Array<{
    id: string;
    taskId: string;
    staffId: string;
    staff: { id: string; fullName: string; email: string };
    task: { id: string; name: string; durationMinutes: number };
  }>;
}

function formatGmt7Range(startIso: string | null | undefined, endIso: string | null | undefined): string {
  if (!startIso) return "—";
  const tz = "Asia/Ho_Chi_Minh";
  const start = new Date(startIso);
  const startTime = start.toLocaleTimeString("vi-VN", { timeZone: tz, hour: "2-digit", minute: "2-digit" });
  const datePart = start.toLocaleDateString("vi-VN", {
    timeZone: tz,
    weekday: "short",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
  if (!endIso) return `${startTime} • ${datePart}`;
  const end = new Date(endIso);
  const endTime = end.toLocaleTimeString("vi-VN", { timeZone: tz, hour: "2-digit", minute: "2-digit" });
  const mins = Math.max(1, Math.round((end.getTime() - start.getTime()) / 60_000));
  return `${startTime} – ${endTime} • ${datePart} (${mins} phút)`;
}

export function StudentSessionsManager() {
  const [sessions, setSessions] = useState<ManagedSession[]>([]);
  const [total, setTotal] = useState(0);
  const [offset, setOffset] = useState(0);
  const limit = 25;

  const [search, setSearch] = useState("");
  const [staffIdFilter, setStaffIdFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [staffOptions, setStaffOptions] = useState<Array<{ id: string; fullName: string; email: string }>>([]);
  const [zoomOptions, setZoomOptions] = useState<Array<{ id: string; label: string; capacityTier: number }>>([]);
  const [loading, setLoading] = useState(false);
  const [banner, setBanner] = useState("");

  // Edit state
  const [editingSession, setEditingSession] = useState<ManagedSession | null>(null);
  const [editTitle, setEditTitle] = useState("");
  const [editZoomId, setEditZoomId] = useState("");
  const [editStaffId, setEditStaffId] = useState("");
  const [editStatus, setEditStatus] = useState("PENDING");
  const [savingEdit, setSavingEdit] = useState(false);

  // Reschedule state (quét khung giờ khả dụng thực tế + Domino)
  const [rescheduleTarget, setRescheduleTarget] = useState<ManagedSession | null>(null);
  const [rescheduleSlots, setRescheduleSlots] = useState<SlotOption[]>([]);
  const [reschedulePicked, setReschedulePicked] = useState<SlotOption | null>(null);
  const [rescheduleOffsetDays, setRescheduleOffsetDays] = useState(0);
  const [loadingSlots, setLoadingSlots] = useState(false);
  const [dominoPicked, setDominoPicked] = useState<Record<number, SlotOption>>({});
  const [dominoAvailable, setDominoAvailable] = useState<Record<number, SlotOption[]>>({});
  const [loadingDominoOrder, setLoadingDominoOrder] = useState<number | null>(null);
  const [submittingReschedule, setSubmittingReschedule] = useState(false);

  const loadSessions = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({ limit: String(limit), offset: String(offset) });
      if (search.trim()) qs.set("search", search.trim());
      if (staffIdFilter) qs.set("staffId", staffIdFilter);
      if (statusFilter) qs.set("status", statusFilter);

      const res = await fetch(`/api/booked-sessions?${qs.toString()}`);
      const data = await res.json();
      if (res.ok) {
        setSessions(data.sessions ?? []);
        setTotal(data.pagination?.total ?? 0);
        setStaffOptions(data.staffOptions ?? []);
        setZoomOptions(data.zoomOptions ?? []);
      } else {
        setBanner(`⚠️ ${data.error ?? "Không tải được danh sách lịch học viên."}`);
      }
    } finally {
      setLoading(false);
    }
  }, [offset, search, staffIdFilter, statusFilter]);

  useEffect(() => {
    void loadSessions();
  }, [loadSessions]);

  function openEdit(s: ManagedSession) {
    setRescheduleTarget(null);
    setEditingSession(s);
    setEditTitle(s.title);
    setEditZoomId(s.zoom?.id ?? "");
    setEditStaffId(s.assignments[0]?.staffId ?? "");
    setEditStatus(s.attendanceStatus);
    setBanner("");
  }

  async function handleSaveEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!editingSession) return;
    setSavingEdit(true);
    setBanner("");
    try {
      const res = await fetch(`/api/booked-sessions/${editingSession.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: editTitle,
          zoomId: editZoomId || null,
          staffId: editStaffId || null,
          attendanceStatus: editStatus,
        }),
      });
      const data = await res.json();
      if (res.ok) {
        setBanner(`✅ Đã cập nhật buổi học "${editTitle}" & đồng bộ lại Lịch chung.`);
        setEditingSession(null);
        await loadSessions();
      } else {
        setBanner(`❌ ${data.error ?? "Không thể cập nhật buổi học."}`);
      }
    } finally {
      setSavingEdit(false);
    }
  }

  async function handleDelete(s: ManagedSession) {
    if (s.attendanceStatus === "COMPLETED" || s.attendanceStatus === "NO_SHOW") {
      setBanner("⚠️ Không thể xóa buổi học đã hoàn thành hoặc đã điểm danh.");
      return;
    }
    const ok = window.confirm(
      `Xác nhận XÓA lịch buổi học "${s.title}" của học viên ${s.enrollment.student.fullName} (${formatGmt7Range(s.startTimeUtc, s.endTimeUtc)})?\n\nBuổi học sẽ được mở lại về trạng thái chưa đặt trên Magic Link để học viên chọn lịch mới, và gỡ khỏi Lịch chung.`
    );
    if (!ok) return;
    setBanner("");
    const res = await fetch(`/api/booked-sessions/${s.id}`, { method: "DELETE" });
    const data = await res.json();
    if (res.ok) {
      setBanner(`🗑️ Đã xóa lịch "${s.title}", mở lại trên Magic Link học viên & gỡ khỏi Freedom – Lịch chung.`);
      if (editingSession?.id === s.id) setEditingSession(null);
      if (rescheduleTarget?.id === s.id) setRescheduleTarget(null);
      await loadSessions();
    } else {
      setBanner(`❌ ${data.error ?? "Không thể xóa buổi học."}`);
    }
  }

  const subsequentSessions = rescheduleTarget
    ? rescheduleTarget.enrollment.bookedSessions.filter(
        (s) => s.sequenceOrder > rescheduleTarget.sequenceOrder
      )
    : [];
  const nextSession = subsequentSessions[0];
  const minGapMs =
    (rescheduleTarget?.enrollment.template.minHoursBetweenSessions ?? 24) * 3_600_000;
  const triggersDomino = Boolean(
    reschedulePicked &&
      nextSession?.startTimeUtc &&
      new Date(reschedulePicked.endUtc).getTime() + minGapMs >
        new Date(nextSession.startTimeUtc).getTime()
  );
  const canConfirmReschedule = Boolean(
    reschedulePicked &&
      (!triggersDomino || subsequentSessions.every((s) => Boolean(dominoPicked[s.sequenceOrder])))
  );

  async function scanRescheduleSlots(target: ManagedSession, offsetDays = 0) {
    setLoadingSlots(true);
    setRescheduleOffsetDays(offsetDays);
    try {
      const prevSession = target.enrollment.bookedSessions.find(
        (s) => s.sequenceOrder === target.sequenceOrder - 1
      );
      const excludeIds = target.enrollment.bookedSessions
        .filter((s) => s.sequenceOrder >= target.sequenceOrder)
        .map((s) => s.id);
      const existingSessionStartsUtc = target.enrollment.bookedSessions
        .filter((s) => s.sequenceOrder < target.sequenceOrder && s.startTimeUtc)
        .map((s) => s.startTimeUtc!);

      const gapMs = target.enrollment.template.minHoursBetweenSessions * 3_600_000;
      const baseStartMs = Math.max(
        Date.now() + 30 * 60_000,
        new Date(target.enrollment.startDate).getTime(),
        prevSession?.endTimeUtc ? new Date(prevSession.endTimeUtc).getTime() + gapMs : 0
      );
      const windowStart = new Date(baseStartMs + offsetDays * 86_400_000);
      const windowEnd = new Date(
        Math.min(windowStart.getTime() + 14 * 86_400_000, new Date(target.enrollment.endDate).getTime())
      );

      if (windowStart.getTime() >= windowEnd.getTime()) {
        setRescheduleSlots([]);
        return;
      }

      const res = await fetch("/api/booking/availability", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          enrollmentId: target.enrollment.id,
          sequenceOrder: target.sequenceOrder,
          windowStartUtc: windowStart.toISOString(),
          windowEndUtc: windowEnd.toISOString(),
          excludeBookedSessionIds: excludeIds,
          existingSessionStartsUtc,
        }),
      });
      const data = await res.json();
      setRescheduleSlots(data.slots ?? []);
    } finally {
      setLoadingSlots(false);
    }
  }

  async function scanDominoForOrder(subOrder: number, prevEndUtc: string) {
    if (!rescheduleTarget) return;
    setLoadingDominoOrder(subOrder);
    try {
      const excludeIds = rescheduleTarget.enrollment.bookedSessions
        .filter((s) => s.sequenceOrder >= rescheduleTarget.sequenceOrder)
        .map((s) => s.id);
      const existingSessionStartsUtc = [
        ...rescheduleTarget.enrollment.bookedSessions
          .filter((s) => s.sequenceOrder < rescheduleTarget.sequenceOrder && s.startTimeUtc)
          .map((s) => s.startTimeUtc!),
        ...(reschedulePicked ? [reschedulePicked.startUtc] : []),
        ...Object.entries(dominoPicked)
          .filter(([ord]) => Number(ord) < subOrder)
          .map(([, sl]) => sl.startUtc),
      ];

      const windowStart = new Date(Math.max(Date.now() + 30 * 60_000, new Date(prevEndUtc).getTime() + minGapMs));
      const windowEnd = new Date(
        Math.min(
          windowStart.getTime() + 14 * 86_400_000,
          new Date(rescheduleTarget.enrollment.endDate).getTime()
        )
      );

      if (windowStart.getTime() >= windowEnd.getTime()) {
        setDominoAvailable((prev) => ({ ...prev, [subOrder]: [] }));
        return;
      }

      const res = await fetch("/api/booking/availability", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          enrollmentId: rescheduleTarget.enrollment.id,
          sequenceOrder: subOrder,
          windowStartUtc: windowStart.toISOString(),
          windowEndUtc: windowEnd.toISOString(),
          excludeBookedSessionIds: excludeIds,
          existingSessionStartsUtc,
        }),
      });
      const data = await res.json();
      setDominoAvailable((prev) => ({ ...prev, [subOrder]: data.slots ?? [] }));
    } finally {
      setLoadingDominoOrder(null);
    }
  }

  function openReschedule(s: ManagedSession) {
    setEditingSession(null);
    setRescheduleTarget(s);
    setReschedulePicked(null);
    setDominoPicked({});
    setDominoAvailable({});
    setBanner("");
    void scanRescheduleSlots(s, 0);
  }

  async function handleConfirmReschedule(e: React.FormEvent) {
    e.preventDefault();
    if (!rescheduleTarget || !reschedulePicked || !canConfirmReschedule) return;
    setSubmittingReschedule(true);
    setBanner("");
    try {
      const subsequentProposedSlots = triggersDomino
        ? subsequentSessions
            .filter((s) => dominoPicked[s.sequenceOrder])
            .map((s) => {
              const sl = dominoPicked[s.sequenceOrder];
              return {
                sequenceOrder: s.sequenceOrder,
                startUtc: sl.startUtc,
                endUtc: sl.endUtc,
                zoomId: sl.zoomId ?? null,
                masterEventId: sl.masterEventId ?? null,
                assignments: (sl.assignments ?? []).map((a) => ({
                  taskId: a.taskId,
                  staffId: a.staffId,
                  startUtc: a.startUtc,
                  endUtc: a.endUtc,
                })),
              };
            })
        : undefined;

      const res = await fetch("/api/reschedule", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          enrollmentId: rescheduleTarget.enrollment.id,
          actorId: rescheduleTarget.enrollment.student.id,
          targetSessionId: rescheduleTarget.id,
          proposedStartUtc: reschedulePicked.startUtc,
          proposedEndUtc: reschedulePicked.endUtc,
          proposedZoomId: reschedulePicked.zoomId ?? null,
          proposedMasterEventId: reschedulePicked.masterEventId ?? null,
          proposedAssignments: (reschedulePicked.assignments ?? []).map((a) => ({
            taskId: a.taskId,
            staffId: a.staffId,
            startUtc: a.startUtc,
            endUtc: a.endUtc,
          })),
          subsequentProposedSlots,
          isOperatorOverride: true, // Quản trị viên & Staff được phép dời lịch hộ kể cả <24h
        }),
      });
      const data = await res.json();
      if (res.ok) {
        setBanner(
          `✅ Đã dời lịch thành công cho học viên ${rescheduleTarget.enrollment.student.fullName} & đồng bộ Lịch chung!`
        );
        setRescheduleTarget(null);
        setReschedulePicked(null);
        await loadSessions();
      } else {
        setBanner(`❌ ${data.error ?? "Không thể dời lịch."}`);
      }
    } finally {
      setSubmittingReschedule(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-bold text-slate-900 flex items-center gap-2">
              <CalendarClock className="h-4 w-4 text-indigo-600" />
              Quản lý Lịch đã lên của Học viên ({total})
            </h2>
            <p className="text-xs text-slate-500">
              Quản trị viên, CSKH và Giảng viên/Staff có thể xem, sửa thông tin, dời lịch (theo khung giờ khả dụng) hoặc xóa buổi học.
            </p>
          </div>
          <button
            onClick={() => void loadSessions()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            Làm mới
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-2.5" />
            <input
              value={search}
              onChange={(e) => {
                setOffset(0);
                setSearch(e.target.value);
              }}
              placeholder="Tìm theo tên/email học viên, tên buổi học..."
              className="w-full rounded-lg border border-slate-300 pl-8 pr-3 py-1.5"
            />
          </div>
          <select
            value={staffIdFilter}
            onChange={(e) => {
              setOffset(0);
              setStaffIdFilter(e.target.value);
            }}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
          >
            <option value="">Tất cả Giảng viên</option>
            {staffOptions.map((st) => (
              <option key={st.id} value={st.id}>
                {st.fullName}
              </option>
            ))}
          </select>
          <select
            value={statusFilter}
            onChange={(e) => {
              setOffset(0);
              setStatusFilter(e.target.value);
            }}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
          >
            <option value="">Tất cả trạng thái (trừ đã dời)</option>
            <option value="PENDING">Sắp diễn ra (PENDING)</option>
            <option value="PENDING_CONFIRMATION">Chờ xác nhận (PENDING_CONFIRMATION)</option>
            <option value="COMPLETED">Đã hoàn thành (COMPLETED)</option>
            <option value="NO_SHOW">Vắng mặt (NO_SHOW)</option>
          </select>
        </div>

        {banner && (
          <div className="rounded-xl border border-indigo-200 bg-indigo-50 px-3.5 py-2.5 text-xs text-indigo-900">
            {banner}
          </div>
        )}
      </div>

      {/* Form Sửa thông tin buổi học */}
      {editingSession && (
        <form
          onSubmit={handleSaveEdit}
          className="rounded-2xl border border-amber-300 bg-amber-50/50 p-4 shadow-sm space-y-3"
        >
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-900">
              ✏️ Sửa thông tin: Buổi {editingSession.sequenceOrder} — HV: {editingSession.enrollment.student.fullName}
            </h3>
            <button
              type="button"
              onClick={() => setEditingSession(null)}
              className="text-slate-500 hover:text-slate-800"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 text-xs">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Tiêu đề buổi học</label>
              <input
                required
                value={editTitle}
                onChange={(e) => setEditTitle(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Giảng viên phụ trách</label>
              <select
                value={editStaffId}
                onChange={(e) => setEditStaffId(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
              >
                <option value="">-- Giữ nguyên --</option>
                {staffOptions.map((st) => (
                  <option key={st.id} value={st.id}>
                    {st.fullName}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Phòng One Zoom</label>
              <select
                value={editZoomId}
                onChange={(e) => setEditZoomId(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
              >
                <option value="">-- Chưa gắn phòng --</option>
                {zoomOptions.map((z) => (
                  <option key={z.id} value={z.id}>
                    {z.label} (Tier {z.capacityTier})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Trạng thái điểm danh</label>
              <select
                value={editStatus}
                onChange={(e) => setEditStatus(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
              >
                <option value="PENDING">PENDING (Sắp diễn ra)</option>
                <option value="PENDING_CONFIRMATION">PENDING_CONFIRMATION (Chờ xác nhận)</option>
                <option value="COMPLETED">COMPLETED (Đã hoàn thành)</option>
                <option value="NO_SHOW">NO_SHOW (Vắng mặt)</option>
              </select>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              disabled={savingEdit}
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-1.5 text-xs font-bold text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              <CheckCircle2 className="h-3.5 w-3.5" />
              {savingEdit ? "Đang lưu..." : "Lưu thay đổi & Đồng bộ Lịch"}
            </button>
            <button
              type="button"
              onClick={() => setEditingSession(null)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700"
            >
              Hủy
            </button>
          </div>
        </form>
      )}

      {/* Form Dời lịch theo khung giờ khả dụng (quyền Quản trị viên / Staff) */}
      {rescheduleTarget && (
        <form
          onSubmit={handleConfirmReschedule}
          className="rounded-2xl border border-indigo-300 bg-indigo-50/40 p-4 shadow-sm space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-indigo-950">
                🔄 Dời lịch: Buổi {rescheduleTarget.sequenceOrder} ({rescheduleTarget.title}) — HV:{" "}
                {rescheduleTarget.enrollment.student.fullName}
              </h3>
              <p className="text-[11px] text-slate-600">
                Quyền nội bộ (Admin/Staff Override): Quét theo lịch trống Giảng viên, phòng One Zoom &amp; định mức{" "}
                {rescheduleTarget.enrollment.template.maxSessionsPerWeek} buổi/tuần.
              </p>
            </div>
            <div className="flex items-center gap-1.5 text-xs">
              {rescheduleOffsetDays > 0 && (
                <button
                  type="button"
                  onClick={() =>
                    void scanRescheduleSlots(rescheduleTarget, Math.max(0, rescheduleOffsetDays - 14))
                  }
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 font-medium text-slate-700"
                >
                  ← 14 ngày trước
                </button>
              )}
              <button
                type="button"
                onClick={() => void scanRescheduleSlots(rescheduleTarget, rescheduleOffsetDays + 14)}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 font-medium text-slate-700"
              >
                14 ngày tiếp →
              </button>
              <button
                type="button"
                onClick={() => setRescheduleTarget(null)}
                className="rounded-lg border border-slate-300 bg-white p-1 text-slate-500 hover:text-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          {loadingSlots ? (
            <p className="text-xs text-slate-500 py-3">Đang quét khung giờ khả dụng...</p>
          ) : rescheduleSlots.length === 0 ? (
            <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-xl p-3">
              Không còn khung giờ trống trong 14 ngày này. Bấm &ldquo;14 ngày tiếp →&rdquo; để xem tuần sau.
            </p>
          ) : (
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3 max-h-60 overflow-y-auto pr-1">
              {rescheduleSlots.map((slot, idx) => {
                const selected = reschedulePicked?.startUtc === slot.startUtc;
                return (
                  <button
                    key={`${slot.startUtc}-${idx}`}
                    type="button"
                    onClick={() => {
                      setReschedulePicked(slot);
                      setDominoPicked({});
                      setDominoAvailable({});
                      if (
                        nextSession?.startTimeUtc &&
                        new Date(slot.endUtc).getTime() + minGapMs >
                          new Date(nextSession.startTimeUtc).getTime()
                      ) {
                        void scanDominoForOrder(nextSession.sequenceOrder, slot.endUtc);
                      }
                    }}
                    className={`text-left rounded-xl border p-2.5 text-xs transition ${
                      selected
                        ? "border-indigo-600 bg-indigo-50 ring-2 ring-indigo-200"
                        : "border-slate-200 bg-white hover:border-indigo-300"
                    }`}
                  >
                    <div className="font-bold text-slate-900">
                      {formatGmt7Range(slot.startUtc, slot.endUtc)}
                    </div>
                    <div className="mt-0.5 text-[11px] text-slate-600">
                      {slot.assignments?.length
                        ? `GV: ${Array.from(new Set(slot.assignments.map((a) => a.staffName))).join(", ")}`
                        : "Ca Group cố định"}
                      {slot.zoomLabel ? ` • ${slot.zoomLabel}` : ""}
                    </div>
                  </button>
                );
              })}
            </div>
          )}

          {triggersDomino && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 space-y-2.5">
              <div className="text-xs font-bold text-rose-800">
                Kích hoạt Domino (FR-09): Chọn lại khung giờ cho các buổi phía sau:
              </div>
              {subsequentSessions.map((sub, idx) => {
                const prevEnd =
                  idx === 0
                    ? reschedulePicked?.endUtc
                    : dominoPicked[subsequentSessions[idx - 1].sequenceOrder]?.endUtc;
                const subSlots = dominoAvailable[sub.sequenceOrder] ?? [];
                const pickedSub = dominoPicked[sub.sequenceOrder];
                return (
                  <div key={sub.id} className="rounded-xl border border-rose-200 bg-white p-2.5 space-y-1.5">
                    <div className="flex items-center justify-between text-xs font-semibold text-rose-950">
                      <span>Buổi {sub.sequenceOrder}: {sub.title}</span>
                      {prevEnd && (
                        <button
                          type="button"
                          onClick={() => void scanDominoForOrder(sub.sequenceOrder, prevEnd)}
                          className="rounded border border-rose-300 bg-rose-50 px-2 py-0.5 text-[11px]"
                        >
                          {loadingDominoOrder === sub.sequenceOrder ? "Đang quét..." : "Quét lại"}
                        </button>
                      )}
                    </div>
                    <div className="grid gap-1.5 sm:grid-cols-2 max-h-36 overflow-y-auto">
                      {subSlots.map((sl, sIdx) => (
                        <button
                          key={`${sub.id}-${sl.startUtc}-${sIdx}`}
                          type="button"
                          onClick={() => {
                            setDominoPicked((prev) => ({ ...prev, [sub.sequenceOrder]: sl }));
                            const nextSub = subsequentSessions.find(
                              (x) => x.sequenceOrder === sub.sequenceOrder + 1
                            );
                            if (nextSub) void scanDominoForOrder(nextSub.sequenceOrder, sl.endUtc);
                          }}
                          className={`text-left rounded-lg border p-2 text-[11px] ${
                            pickedSub?.startUtc === sl.startUtc
                              ? "border-rose-600 bg-rose-50 font-semibold"
                              : "border-slate-200 bg-white hover:border-rose-300"
                          }`}
                        >
                          {formatGmt7Range(sl.startUtc, sl.endUtc)}
                        </button>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          <button
            disabled={submittingReschedule || !canConfirmReschedule}
            className={`rounded-lg px-4 py-2 text-xs font-bold text-white ${
              submittingReschedule || !canConfirmReschedule
                ? "bg-slate-300 cursor-not-allowed"
                : "bg-indigo-600 hover:bg-indigo-700"
            }`}
          >
            {submittingReschedule ? "Đang dời lịch..." : "Xác nhận Dời lịch & Đồng bộ Lịch chung"}
          </button>
        </form>
      )}

      {/* Bảng danh sách lịch học viên */}
      <div className="rounded-2xl border border-slate-200 bg-white shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
              <tr>
                <th className="py-3 px-4 font-semibold">Thời gian (GMT+7)</th>
                <th className="py-3 px-4 font-semibold">Học viên &amp; Gói</th>
                <th className="py-3 px-4 font-semibold">Buổi học</th>
                <th className="py-3 px-4 font-semibold">Giảng viên &amp; Zoom</th>
                <th className="py-3 px-4 font-semibold">Trạng thái</th>
                <th className="py-3 px-4 font-semibold text-right">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {sessions.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-slate-500">
                    {loading ? "Đang tải danh sách lịch học viên..." : "Chưa có buổi học nào khớp bộ lọc."}
                  </td>
                </tr>
              ) : (
                sessions.map((s) => {
                  const trainers = Array.from(new Set(s.assignments.map((a) => a.staff.fullName)));
                  return (
                    <tr key={s.id} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4 font-semibold text-slate-900 whitespace-nowrap">
                        {formatGmt7Range(s.startTimeUtc, s.endTimeUtc)}
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-semibold text-slate-900">{s.enrollment.student.fullName}</div>
                        <div className="text-[11px] text-slate-500">
                          {s.enrollment.student.email} • {s.enrollment.template.name}
                        </div>
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-semibold text-slate-900">
                          Buổi {s.sequenceOrder}: {s.title}
                        </div>
                        <span className="inline-block mt-0.5 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600">
                          {s.sessionMode}
                        </span>
                      </td>
                      <td className="py-3 px-4">
                        <div className="text-slate-800 font-medium">
                          {trainers.length ? trainers.join(", ") : "Chưa gán GV"}
                        </div>
                        {s.zoom ? (
                          <a
                            href={s.zoom.meetingUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 text-[11px] text-sky-700 hover:underline mt-0.5"
                          >
                            <Video className="h-3 w-3" />
                            {s.zoom.label} (Pass: {s.zoom.passcode})
                          </a>
                        ) : (
                          <div className="text-[11px] text-slate-400">Chưa gắn Zoom</div>
                        )}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                            s.attendanceStatus === "COMPLETED"
                              ? "bg-emerald-50 text-emerald-700"
                              : s.attendanceStatus === "PENDING_CONFIRMATION"
                                ? "bg-amber-50 text-amber-800"
                                : s.attendanceStatus === "NO_SHOW"
                                  ? "bg-rose-50 text-rose-700"
                                  : "bg-indigo-50 text-indigo-700"
                          }`}
                        >
                          {s.attendanceStatus}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            onClick={() => openEdit(s)}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                          >
                            <Pencil className="h-3 w-3" />
                            Sửa
                          </button>
                          <button
                            onClick={() => openReschedule(s)}
                            className="inline-flex items-center gap-1 rounded-lg border border-indigo-300 bg-indigo-50 px-2.5 py-1 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-100"
                          >
                            <RefreshCw className="h-3 w-3" />
                            Dời lịch
                          </button>
                          {s.attendanceStatus !== "COMPLETED" && s.attendanceStatus !== "NO_SHOW" ? (
                            <button
                              onClick={() => void handleDelete(s)}
                              className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-100"
                            >
                              <Trash2 className="h-3 w-3" />
                              Xóa
                            </button>
                          ) : (
                            <span
                              title="Chỉ được xóa buổi học học viên chưa tham gia"
                              className="inline-flex items-center rounded-lg border border-slate-200 bg-slate-100 px-2 py-1 text-[10px] font-medium text-slate-400 cursor-not-allowed"
                            >
                              Đã tham gia
                            </span>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {total > limit && (
          <div className="flex items-center justify-between border-t border-slate-100 px-4 py-3 text-xs text-slate-600">
            <span>
              Hiển thị {offset + 1}–{Math.min(offset + limit, total)} / {total} buổi học
            </span>
            <div className="flex gap-2">
              <button
                disabled={offset === 0}
                onClick={() => setOffset(Math.max(0, offset - limit))}
                className="rounded-lg border border-slate-300 px-3 py-1 disabled:opacity-40"
              >
                Trang trước
              </button>
              <button
                disabled={offset + limit >= total}
                onClick={() => setOffset(offset + limit)}
                className="rounded-lg border border-slate-300 px-3 py-1 disabled:opacity-40"
              >
                Trang sau
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
