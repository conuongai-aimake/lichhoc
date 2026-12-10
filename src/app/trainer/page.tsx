"use client";

import { useEffect, useState } from "react";
import {
  KeyRound,
  CheckCircle,
  XCircle,
  Eye,
  EyeOff,
  CalendarSync,
  CalendarPlus,
  Trash2,
  Briefcase,
  AlertTriangle,
  Clock,
} from "lucide-react";
import { SharedCalendarBanner } from "@/components/SharedCalendarBanner";
import {
  StaffWorkingHoursEditor,
  type RestBlockItem,
  type WeeklyWorkingHoursMap,
} from "@/components/StaffWorkingHoursEditor";

interface StaffUser {
  id: string;
  fullName: string;
  email: string;
  staffProfile?: {
    calendarSyncChannelId?: string | null;
    weeklyWorkingHours?: WeeklyWorkingHoursMap | null;
    mandatoryRestBlocks?: RestBlockItem[];
  } | null;
}

interface TrainerSession {
  assignmentId: string;
  bookedSessionId: string;
  sessionTitle: string;
  taskName: string;
  startTimeUtc: string;
  endTimeUtc: string;
  attendanceStatus: string;
  student: { fullName: string; email: string };
  zoom: {
    label: string;
    meetingUrl: string;
    passcode: string;
    hostKey: string;
  } | null;
}

interface StaffOtherEvent {
  id: string;
  title: string;
  description: string;
  sourceModule: string;
  eventType: string;
  blocksBooking: boolean;
  countsTowardHealthRule: boolean;
  startTimeUtc: string;
  endTimeUtc: string;
  externalRefId?: string | null;
  status: string;
}

const SOURCE_MODULE_LABELS: Record<string, string> = {
  INTERNAL_MEETING: "Họp nội bộ / Đào tạo",
  OPERATIONS: "Vận hành / CSKH",
  SALES_CONSULTATION: "Tư vấn Sales / Chốt deal",
  CONTENT_MARKETING: "Quay video / Livestream",
  PERSONAL_LEAVE: "Nghỉ phép / Việc cá nhân",
  GOOGLE_CALENDAR: "Google Calendar",
  OTHER_MODULE: "Phân hệ mở rộng khác",
};

function formatGmt7SessionRange(startIso: string, endIso: string): string {
  const tz = "Asia/Ho_Chi_Minh";
  const start = new Date(startIso);
  const end = new Date(endIso);
  const startTime = start.toLocaleTimeString("vi-VN", { timeZone: tz, hour: "2-digit", minute: "2-digit" });
  const endTime = end.toLocaleTimeString("vi-VN", { timeZone: tz, hour: "2-digit", minute: "2-digit" });
  const datePart = start.toLocaleDateString("vi-VN", {
    timeZone: tz,
    weekday: "short",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
  const mins = Math.max(1, Math.round((end.getTime() - start.getTime()) / 60_000));
  return `${startTime} – ${endTime} • ${datePart} (${mins} phút • GMT+7)`;
}

export default function TrainerPage() {
  const [staffList, setStaffList] = useState<StaffUser[]>([]);
  const [canSelectAll, setCanSelectAll] = useState(false);
  const [selectedStaffId, setSelectedStaffId] = useState("");
  const [activeTab, setActiveTab] = useState<"coaching" | "other-events" | "working-hours">("coaching");
  const [schedule, setSchedule] = useState<TrainerSession[]>([]);
  const [otherEvents, setOtherEvents] = useState<StaffOtherEvent[]>([]);
  const [revealedHostKeys, setRevealedHostKeys] = useState<Record<string, boolean>>({});
  const [message, setMessage] = useState("");
  const [overlapAlerts, setOverlapAlerts] = useState<string[]>([]);
  const [confirmingSessionId, setConfirmingSessionId] = useState<string | null>(null);
  const [actualEndLocal, setActualEndLocal] = useState<string>("");
  const [timeFilter, setTimeFilter] = useState<"upcoming" | "past" | "all">("upcoming");
  const [sortOrder, setSortOrder] = useState<"asc" | "desc">("asc");

  // Add cross-module event form
  const [evtTitle, setEvtTitle] = useState("");
  const [evtModule, setEvtModule] = useState("INTERNAL_MEETING");
  const [evtStart, setEvtStart] = useState("");
  const [evtEnd, setEvtEnd] = useState("");
  const [evtBlocksBooking, setEvtBlocksBooking] = useState(true);
  const [evtCountsHealth, setEvtCountsHealth] = useState(true);
  const [evtRefId, setEvtRefId] = useState("");

  async function refreshStaffList() {
    const data = await fetch("/api/staff").then((r) => r.json());
    if (data.staff) {
      setStaffList(data.staff);
      setCanSelectAll(Boolean(data.canSelectAll));
      if (!selectedStaffId) {
        const own = data.staff.find((s: StaffUser) => s.id === data.currentUserId);
        if (own) setSelectedStaffId(own.id);
        else if (data.staff[0]) setSelectedStaffId(data.staff[0].id);
      }
    }
  }

  useEffect(() => {
    refreshStaffList().catch(() => setMessage("Chưa kết nối cơ sở dữ liệu."));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function loadStaffSchedules(staffId: string) {
    if (!staffId) return;
    const [coachRes, evtRes] = await Promise.all([
      fetch(`/api/trainer/schedule?staffId=${staffId}`).then((r) => r.json()),
      fetch(`/api/staff/events?staffId=${staffId}`).then((r) => r.json()),
    ]);
    if (coachRes.schedule) setSchedule(coachRes.schedule);
    if (evtRes.events) setOtherEvents(evtRes.events);
  }

  useEffect(() => {
    loadStaffSchedules(selectedStaffId);
  }, [selectedStaffId]);

  async function markAttendance(
    bookedSessionId: string,
    status: "COMPLETED" | "NO_SHOW",
    customActualEndIso?: string
  ) {
    setOverlapAlerts([]);
    const res = await fetch("/api/trainer/attendance", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        bookedSessionId,
        status,
        completedById: selectedStaffId || undefined,
        ...(customActualEndIso ? { actualEndTimeUtc: customActualEndIso } : {}),
      }),
    });
    const data = await res.json();
    if (res.ok) {
      const ot = data.overtimeSummary;
      if (ot?.alertMessages?.length > 0) {
        setOverlapAlerts(ot.alertMessages);
      }
      setMessage(
        status === "COMPLETED"
          ? `Đã xác nhận Hoàn thành (Kế hoạch: ${ot?.plannedDurationMinutes ?? 0}p | Thực tế: ${ot?.actualDurationMinutes ?? 0}p | Overtime: +${ot?.overtimeMinutes ?? 0}p).`
          : "Đã ghi nhận Học viên Vắng mặt."
      );
      setConfirmingSessionId(null);
      setSchedule((prev) =>
        prev.map((s) => (s.bookedSessionId === bookedSessionId ? { ...s, attendanceStatus: status } : s))
      );
    } else {
      setMessage(data.error ?? "Không thể xác nhận phiên học.");
    }
  }

  function openCompletionForm(item: TrainerSession) {
    setConfirmingSessionId(item.bookedSessionId);
    const localEnd = new Date(new Date(item.endTimeUtc).getTime() + 7 * 3_600_000)
      .toISOString()
      .slice(0, 16);
    setActualEndLocal(localEnd);
  }

  async function handleAddOtherEvent(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedStaffId || !evtStart || !evtEnd) return;
    setMessage("");

    const res = await fetch("/api/staff/events", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        staffId: selectedStaffId,
        title: evtTitle,
        sourceModule: evtModule,
        eventType: evtModule === "PERSONAL_LEAVE" ? "LEAVE" : "WORK_TASK",
        blocksBooking: evtBlocksBooking,
        countsTowardHealthRule: evtCountsHealth,
        startTimeUtc: new Date(evtStart).toISOString(),
        endTimeUtc: new Date(evtEnd).toISOString(),
        externalRefId: evtRefId.trim() || null,
      }),
    });

    const data = await res.json();
    if (res.ok) {
      setEvtTitle("");
      setEvtRefId("");
      setMessage(
        "Đã thêm lịch sự kiện/công việc phân hệ khác — khung giờ đã được tự động loại trừ khỏi ma trận booking."
      );
      loadStaffSchedules(selectedStaffId);
    } else {
      setMessage(data.error ?? "Không thể thêm lịch sự kiện");
    }
  }

  async function handleCancelEvent(id: string) {
    const res = await fetch(`/api/staff/events/${id}`, { method: "DELETE" });
    if (res.ok) {
      setMessage("Đã hủy lịch sự kiện và mở lại khung giờ cho booking.");
      loadStaffSchedules(selectedStaffId);
    }
  }

  const currentStaff = staffList.find((s) => s.id === selectedStaffId);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Cổng Giảng Viên &amp; Nhân Sự (Staff)</h1>
          <p className="text-sm text-slate-500">
            Lịch Coaching (Host Key + Điểm danh) &amp; Quản lý lịch sự kiện/công việc đa phân hệ để loại trừ khung giờ booking.
          </p>
        </div>

        {canSelectAll ? (
          <select
            value={selectedStaffId}
            onChange={(e) => setSelectedStaffId(e.target.value)}
            className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-medium"
          >
            {staffList.map((s) => (
              <option key={s.id} value={s.id}>
                {s.fullName} ({s.email})
              </option>
            ))}
          </select>
        ) : currentStaff ? (
          <div className="rounded-xl border border-indigo-200 bg-indigo-50 px-3.5 py-2 text-xs font-semibold text-indigo-900">
            Hồ sơ của bạn: {currentStaff.fullName} ({currentStaff.email})
          </div>
        ) : null}
      </div>

      {message && (
        <div className="rounded-xl border border-indigo-200 bg-indigo-50 px-4 py-3 text-sm text-indigo-800">
          {message}
        </div>
      )}

      <SharedCalendarBanner />

      {overlapAlerts.length > 0 && (
        <div className="rounded-2xl border-2 border-rose-500 bg-rose-50 p-4 text-xs text-rose-900 space-y-1">
          <div className="font-bold flex items-center gap-1.5 text-sm text-rose-800">
            <AlertTriangle className="h-4 w-4 text-rose-600" />
            CẢNH BÁO ĐỎ OVERTIME / ĐÈ CA KẾ TIẾP (Đã thông báo Admin)
          </div>
          {overlapAlerts.map((a, i) => (
            <div key={i}>• {a}</div>
          ))}
        </div>
      )}

      {/* Mobile-first 1-Tap Action Cards cho các phiên Chờ xác nhận hoàn thành (SRS v1.1 Mục 3 & 4A) */}
      {schedule.filter(
        (s) =>
          (s.attendanceStatus === "PENDING" || s.attendanceStatus === "PENDING_CONFIRMATION") &&
          new Date(s.endTimeUtc).getTime() < Date.now()
      ).length > 0 && (
        <div className="rounded-2xl border-2 border-amber-400 bg-amber-50 p-4 space-y-3">
          <div className="flex items-center gap-2 text-sm font-bold text-amber-950">
            <Clock className="h-4 w-4 text-amber-700" />
            Phiên đã kết thúc — Bắt buộc bấm Xác nhận Hoàn thành
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            {schedule
              .filter(
                (s) =>
                  (s.attendanceStatus === "PENDING" || s.attendanceStatus === "PENDING_CONFIRMATION") &&
                  new Date(s.endTimeUtc).getTime() < Date.now()
              )
              .map((item) => {
                const over2h = Date.now() - new Date(item.endTimeUtc).getTime() > 2 * 3_600_000;
                return (
                  <div key={item.assignmentId} className="rounded-xl bg-white p-4 border border-amber-200 shadow-sm space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="font-bold text-sm text-slate-900">{item.sessionTitle}</div>
                        <div className="text-xs text-slate-600">HV: {item.student.fullName}</div>
                      </div>
                      {over2h && (
                        <span className="rounded bg-rose-100 px-2 py-0.5 text-[10px] font-bold text-rose-700">
                          Quá 2h!
                        </span>
                      )}
                    </div>
                    <button
                      onClick={() => openCompletionForm(item)}
                      className="w-full rounded-xl bg-emerald-600 py-3 text-sm font-bold text-white shadow-sm hover:bg-emerald-700 active:scale-[0.99]"
                    >
                      ✓ Xác nhận Hoàn thành / Ghi Overtime
                    </button>
                  </div>
                );
              })}
          </div>
        </div>
      )}

      {currentStaff && (
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
              <CalendarSync className="h-4 w-4 text-emerald-600" />
              Đồng bộ Google Calendar 2 chiều (Webhook &lt; 5s) + Lịch Đa Phân Hệ
            </div>
            <div className="text-xs text-slate-500">
              Channel ID: {currentStaff.staffProfile?.calendarSyncChannelId ?? "Chưa kết nối"} •{" "}
              Khung giờ nghỉ bắt buộc:{" "}
              {Array.isArray(currentStaff.staffProfile?.mandatoryRestBlocks)
                ? `${currentStaff.staffProfile.mandatoryRestBlocks.length} khung nghỉ/tuần`
                : "0"}{" "}
              • Lịch phân hệ khác đang khóa: <strong>{otherEvents.length}</strong>
            </div>
          </div>

          <div className="flex flex-wrap rounded-xl border border-slate-200 bg-slate-50 p-1">
            <button
              onClick={() => setActiveTab("coaching")}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                activeTab === "coaching"
                  ? "bg-indigo-600 text-white"
                  : "text-slate-600 hover:bg-white"
              }`}
            >
              Lịch Coaching ({schedule.length})
            </button>
            <button
              onClick={() => setActiveTab("other-events")}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                activeTab === "other-events"
                  ? "bg-indigo-600 text-white"
                  : "text-slate-600 hover:bg-white"
              }`}
            >
              Lịch phân hệ khác ({otherEvents.length})
            </button>
            <button
              onClick={() => setActiveTab("working-hours")}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                activeTab === "working-hours"
                  ? "bg-indigo-600 text-white"
                  : "text-slate-600 hover:bg-white"
              }`}
            >
              Giờ làm &amp; Nghỉ mặc định
            </button>
          </div>
        </div>
      )}

      {activeTab === "working-hours" && currentStaff ? (
        <StaffWorkingHoursEditor
          staffId={currentStaff.id}
          staffName={currentStaff.fullName}
          initialWorkingHours={currentStaff.staffProfile?.weeklyWorkingHours}
          initialRestBlocks={currentStaff.staffProfile?.mandatoryRestBlocks}
          onSaved={() => void refreshStaffList()}
        />
      ) : activeTab === "coaching" ? (
        (() => {
          const nowMs = Date.now();
          const isPastSession = (item: TrainerSession) =>
            new Date(item.endTimeUtc).getTime() < nowMs ||
            item.attendanceStatus === "COMPLETED" ||
            item.attendanceStatus === "NO_SHOW";

          const upcomingCount = schedule.filter((s) => !isPastSession(s)).length;
          const pastCount = schedule.filter((s) => isPastSession(s)).length;

          const filteredSchedule = schedule
            .filter((s) => {
              if (timeFilter === "upcoming") return !isPastSession(s);
              if (timeFilter === "past") return isPastSession(s);
              return true;
            })
            .sort((a, b) => {
              const diff = new Date(a.startTimeUtc).getTime() - new Date(b.startTimeUtc).getTime();
              return sortOrder === "asc" ? diff : -diff;
            });

          return (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-bold text-slate-900">
              Lịch Coaching được phân công ({filteredSchedule.length}/{schedule.length})
            </h2>
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <div className="flex rounded-xl border border-slate-200 bg-white p-0.5">
                {[
                  { id: "upcoming", label: `Chưa diễn ra (${upcomingCount})` },
                  { id: "past", label: `Đã diễn ra (${pastCount})` },
                  { id: "all", label: `Tất cả (${schedule.length})` },
                ].map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setTimeFilter(f.id as typeof timeFilter)}
                    className={`rounded-lg px-2.5 py-1 font-semibold transition ${
                      timeFilter === f.id
                        ? "bg-indigo-600 text-white"
                        : "text-slate-600 hover:bg-slate-100"
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
              <select
                value={sortOrder}
                onChange={(e) => setSortOrder(e.target.value as "asc" | "desc")}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-medium text-slate-700"
              >
                <option value="asc">Sắp theo giờ: Sớm nhất trước</option>
                <option value="desc">Sắp theo giờ: Muộn nhất trước</option>
              </select>
            </div>
          </div>
          {filteredSchedule.length === 0 ? (
            <div className="rounded-2xl border border-slate-200 bg-white p-6 text-sm text-slate-500">
              {schedule.length === 0
                ? "Chưa có buổi học nào được phân công cho giảng viên này."
                : "Không có buổi học nào trong mục đã chọn. Hãy chuyển sang tab \"Tất cả\" hoặc \"Đã diễn ra\"."}
            </div>
          ) : (
            filteredSchedule.map((item) => {
              const revealed = Boolean(revealedHostKeys[item.assignmentId]);
              return (
                <div
                  key={item.assignmentId}
                  className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm flex flex-wrap items-center justify-between gap-4"
                >
                  <div className="space-y-1">
                    <div className="font-bold text-slate-900">{item.sessionTitle}</div>
                    <div className="text-xs text-slate-600">
                      Đầu việc: <strong>{item.taskName}</strong> • Học viên: {item.student.fullName} (
                      {item.student.email})
                    </div>
                    <div className="text-xs text-indigo-700 font-semibold">
                      {formatGmt7SessionRange(item.startTimeUtc, item.endTimeUtc)}
                    </div>
                    {item.zoom && (
                      <div className="mt-2 inline-flex flex-wrap items-center gap-3 rounded-lg bg-amber-50 border border-amber-200 px-3 py-1.5 text-xs">
                        <a
                          href={item.zoom.meetingUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="font-semibold text-indigo-700 underline"
                        >
                          {item.zoom.label}
                        </a>
                        <span className="text-slate-600">Pass: {item.zoom.passcode}</span>
                        <span className="inline-flex items-center gap-1 font-bold text-amber-900">
                          <KeyRound className="h-3.5 w-3.5" />
                          Host Key: {revealed ? item.zoom.hostKey : "••••••"}
                          <button
                            onClick={() =>
                              setRevealedHostKeys((p) => ({
                                ...p,
                                [item.assignmentId]: !revealed,
                              }))
                            }
                            className="ml-1 text-amber-700 hover:text-amber-950"
                            title="Hiện/Ẩn Host Key"
                          >
                            {revealed ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                          </button>
                        </span>
                      </div>
                    )}
                  </div>

                  <div className="flex flex-col items-end gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <a
                        href={`https://calendar.google.com/calendar/render?action=TEMPLATE&text=${encodeURIComponent(
                          `[Coaching] ${item.sessionTitle} — ${item.student.fullName}`
                        )}&dates=${new Date(item.startTimeUtc)
                          .toISOString()
                          .replace(/[-:]/g, "")
                          .replace(/\.\d{3}Z$/, "Z")}/${new Date(item.endTimeUtc)
                          .toISOString()
                          .replace(/[-:]/g, "")
                          .replace(/\.\d{3}Z$/, "Z")}&details=${encodeURIComponent(
                          `Học viên: ${item.student.fullName} (${item.student.email})\nĐầu việc: ${item.taskName}\nLink Zoom: ${item.zoom?.meetingUrl ?? "—"}\nPasscode: ${item.zoom?.passcode ?? "—"}`
                        )}&location=${encodeURIComponent(item.zoom?.meetingUrl ?? "")}`}
                        target="_blank"
                        rel="noreferrer"
                        className="rounded-lg border border-sky-300 bg-sky-50 px-2.5 py-2 text-xs font-semibold text-sky-800 hover:bg-sky-100"
                      >
                        + Lịch cá nhân
                      </a>
                      <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-700">
                        {item.attendanceStatus === "PENDING" && new Date(item.endTimeUtc).getTime() < Date.now()
                          ? "CHỜ XÁC NHẬN"
                          : item.attendanceStatus}
                      </span>
                      <button
                        onClick={() => openCompletionForm(item)}
                        className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
                      >
                        <CheckCircle className="h-3.5 w-3.5" />
                        Xác nhận Hoàn thành
                      </button>
                      <button
                        onClick={() => markAttendance(item.bookedSessionId, "NO_SHOW")}
                        className="inline-flex items-center gap-1 rounded-lg bg-rose-600 px-3 py-2 text-xs font-semibold text-white hover:bg-rose-700"
                      >
                        <XCircle className="h-3.5 w-3.5" />
                        Vắng mặt
                      </button>
                    </div>

                    {confirmingSessionId === item.bookedSessionId && (
                      <div className="w-full sm:w-80 rounded-xl border border-emerald-200 bg-emerald-50/70 p-3 space-y-2 text-xs">
                        <div className="font-bold text-emerald-950">
                          Ghi nhận Giờ kết thúc thực tế (Overtime Logging)
                        </div>
                        <div className="text-slate-600">
                          Kế hoạch:{" "}
                          {Math.round(
                            (new Date(item.endTimeUtc).getTime() - new Date(item.startTimeUtc).getTime()) /
                              60_000
                          )}{" "}
                          phút
                        </div>
                        <input
                          type="datetime-local"
                          value={actualEndLocal}
                          onChange={(e) => setActualEndLocal(e.target.value)}
                          className="w-full rounded-lg border border-emerald-300 bg-white px-2.5 py-1.5 text-xs"
                        />
                        <div className="flex gap-2">
                          <button
                            onClick={() =>
                              markAttendance(
                                item.bookedSessionId,
                                "COMPLETED",
                                new Date(`${actualEndLocal}:00+07:00`).toISOString()
                              )
                            }
                            className="flex-1 rounded-lg bg-emerald-600 py-1.5 font-bold text-white hover:bg-emerald-700"
                          >
                            Lưu &amp; Xác nhận
                          </button>
                          <button
                            onClick={() => setConfirmingSessionId(null)}
                            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-slate-600"
                          >
                            Hủy
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
          );
        })()
      ) : (
        <div className="grid gap-6 lg:grid-cols-3">
          <form
            onSubmit={handleAddOtherEvent}
            className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-3.5"
          >
            <h2 className="font-bold text-slate-900 flex items-center gap-2 text-sm">
              <CalendarPlus className="h-4 w-4 text-indigo-600" />
              Thêm Lịch Sự Kiện / Phân Hệ Khác
            </h2>
            <div>
              <label className="block text-xs font-medium text-slate-700">Tên lịch / công việc</label>
              <input
                required
                value={evtTitle}
                onChange={(e) => setEvtTitle(e.target.value)}
                placeholder="VD: Họp giao ban / Tư vấn Sales KH VIP"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Phân hệ nguồn (Mở rộng)</label>
              <select
                value={evtModule}
                onChange={(e) => {
                  setEvtModule(e.target.value);
                  if (e.target.value === "PERSONAL_LEAVE") setEvtCountsHealth(false);
                }}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              >
                {Object.entries(SOURCE_MODULE_LABELS).map(([k, label]) => (
                  <option key={k} value={k}>
                    {label}
                  </option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-1 gap-2.5">
              <div>
                <label className="block text-xs font-medium text-slate-700">Bắt đầu</label>
                <input
                  type="datetime-local"
                  required
                  value={evtStart}
                  onChange={(e) => setEvtStart(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">Kết thúc</label>
                <input
                  type="datetime-local"
                  required
                  value={evtEnd}
                  onChange={(e) => setEvtEnd(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">
                Mã liên kết phân hệ ngoài (Tùy chọn)
              </label>
              <input
                value={evtRefId}
                onChange={(e) => setEvtRefId(e.target.value)}
                placeholder="VD: CRM-DEAL-102, TASK-45"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div className="space-y-2 pt-1 text-xs text-slate-700">
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={evtBlocksBooking}
                  onChange={(e) => setEvtBlocksBooking(e.target.checked)}
                />
                Loại trừ khung giờ khỏi lịch Booking
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={evtCountsHealth}
                  onChange={(e) => setEvtCountsHealth(e.target.checked)}
                />
                Tính vào giới hạn sức khỏe 5h / 1.5h
              </label>
            </div>
            <button className="w-full rounded-lg bg-indigo-600 py-2 text-sm font-semibold text-white hover:bg-indigo-700">
              Lưu lịch &amp; Chặn khung giờ
            </button>
          </form>

          {(() => {
            const nowMs = Date.now();
            const isPastEvt = (e: StaffOtherEvent) => new Date(e.endTimeUtc).getTime() < nowMs;
            const upcomingEvtCount = otherEvents.filter((e) => !isPastEvt(e)).length;
            const pastEvtCount = otherEvents.filter((e) => isPastEvt(e)).length;
            const filteredOtherEvents = otherEvents
              .filter((e) => {
                if (timeFilter === "upcoming") return !isPastEvt(e);
                if (timeFilter === "past") return isPastEvt(e);
                return true;
              })
              .sort((a, b) => {
                const diff = new Date(a.startTimeUtc).getTime() - new Date(b.startTimeUtc).getTime();
                return sortOrder === "asc" ? diff : -diff;
              });

            return (
          <div className="lg:col-span-2 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-bold text-slate-900 flex items-center gap-2 text-sm">
                <Briefcase className="h-4 w-4 text-slate-600" />
                Lịch Sự Kiện &amp; Công Việc Phân Hệ Khác ({filteredOtherEvents.length}/{otherEvents.length})
              </h2>
              <div className="flex flex-wrap items-center gap-1.5 text-xs">
                {[
                  { id: "upcoming", label: `Chưa diễn ra (${upcomingEvtCount})` },
                  { id: "past", label: `Đã diễn ra (${pastEvtCount})` },
                  { id: "all", label: `Tất cả (${otherEvents.length})` },
                ].map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setTimeFilter(f.id as typeof timeFilter)}
                    className={`rounded-full px-2.5 py-0.5 font-semibold transition ${
                      timeFilter === f.id
                        ? "bg-indigo-600 text-white"
                        : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
                <select
                  value={sortOrder}
                  onChange={(e) => setSortOrder(e.target.value as "asc" | "desc")}
                  className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs"
                >
                  <option value="asc">Sớm nhất trước</option>
                  <option value="desc">Muộn nhất trước</option>
                </select>
              </div>
            </div>
            {filteredOtherEvents.length === 0 ? (
              <p className="py-6 text-sm text-slate-500">
                Không có lịch sự kiện nào trong mục đã chọn.
              </p>
            ) : (
              <div className="divide-y divide-slate-100">
                {filteredOtherEvents.map((evt) => (
                  <div
                    key={evt.id}
                    className="py-3.5 flex flex-wrap items-center justify-between gap-3"
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-sm text-slate-900">{evt.title}</span>
                        <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-[10px] font-bold text-indigo-700">
                          {SOURCE_MODULE_LABELS[evt.sourceModule] ?? evt.sourceModule}
                        </span>
                      </div>
                      <div className="text-xs font-medium text-indigo-700 mt-0.5">
                        {formatGmt7SessionRange(evt.startTimeUtc, evt.endTimeUtc)}
                      </div>
                      <div className="mt-1 flex flex-wrap gap-1.5 text-[11px]">
                        {evt.blocksBooking && (
                          <span className="rounded bg-rose-50 px-2 py-0.5 font-medium text-rose-700">
                            Đang chặn Booking
                          </span>
                        )}
                        {evt.countsTowardHealthRule && (
                          <span className="rounded bg-amber-50 px-2 py-0.5 font-medium text-amber-800">
                            Tính quy tắc 5h/1.5h
                          </span>
                        )}
                        {evt.externalRefId && (
                          <span className="rounded bg-slate-100 px-2 py-0.5 text-slate-600">
                            Ref: {evt.externalRefId}
                          </span>
                        )}
                      </div>
                    </div>

                    <button
                      onClick={() => handleCancelEvent(evt.id)}
                      className="inline-flex items-center gap-1 rounded-lg border border-rose-200 px-2.5 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-50"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Hủy lịch
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
            );
          })()}
        </div>
      )}
    </div>
  );
}
