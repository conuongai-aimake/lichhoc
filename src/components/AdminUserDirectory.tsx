"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  Users,
  Shield,
  RefreshCw,
  FileClock,
  CheckCircle2,
  AlertTriangle,
  Pencil,
  Trash2,
  ArrowRight,
  Search,
} from "lucide-react";
import { SearchableCheckList } from "@/components/SearchableCheckList";
import {
  StaffWorkingHoursEditor,
  type RestBlockItem,
  type WeeklyWorkingHoursMap,
} from "@/components/StaffWorkingHoursEditor";

interface DirectoryUser {
  id: string;
  email: string;
  fullName: string;
  phoneZalo: string;
  role: "ADMIN" | "OPERATOR" | "STAFF" | "STUDENT";
  roles?: Array<"ADMIN" | "OPERATOR" | "STAFF" | "STUDENT">;
  permissions: Record<string, boolean>;
  bookingLocked: boolean;
  feeBalanceVnd: number;
  status: "ACTIVE" | "ON_LEAVE" | "INACTIVE" | "ARCHIVED";
  staffProfile?: {
    capableTaskIds?: string[];
    weeklyHoursQuota?: number;
    calendarConnectionStatus?: string;
    weeklyWorkingHours?: WeeklyWorkingHoursMap | null;
    mandatoryRestBlocks?: RestBlockItem[] | null;
  } | null;
  enrollments: Array<{
    id: string;
    magicToken: string;
    templateName: string;
    tier: string;
    rescheduleUsedCount: number;
    freeRescheduleLimit: number;
    status: string;
  }>;
}

interface AuditLogEntry {
  id: string;
  action: string;
  targetType: string;
  targetId: string;
  details: Record<string, unknown>;
  createdAt: string;
  actor?: { fullName: string; email: string } | null;
}

interface PendingSession {
  id: string;
  title: string;
  endTimeUtc: string;
  studentName: string;
  staffNames: string[];
  overdueOver2Hours: boolean;
}

export function AdminUserDirectory({
  tasks,
}: {
  tasks: Array<{ id: string; name: string; category?: string; durationMinutes?: number }>;
}) {
  const [group, setGroup] = useState<"admin_operator" | "staff" | "audit">("staff");
  const [users, setUsers] = useState<DirectoryUser[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [pendingConfirmations, setPendingConfirmations] = useState<PendingSession[]>([]);
  const [notice, setNotice] = useState("");

  // Tìm kiếm, lọc nhanh theo trạng thái/danh mục & phân trang
  const [userSearch, setUserSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("");
  const [taskCategoryFilter, setTaskCategoryFilter] = useState<string>("");
  const [userPage, setUserPage] = useState(1);
  const USERS_PER_PAGE = 8;

  // Create form
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [phoneZalo, setPhoneZalo] = useState("");
  const [selectedRoles, setSelectedRoles] = useState<Array<"ADMIN" | "OPERATOR" | "STAFF" | "STUDENT">>(["STAFF"]);
  const [weeklyQuota, setWeeklyQuota] = useState(40);
  const [selectedTasks, setSelectedTasks] = useState<string[]>([]);
  const [permTemplates, setPermTemplates] = useState(true);
  const [permFee, setPermFee] = useState(true);
  const [permReportOnly, setPermReportOnly] = useState(false);

  // Inline Edit User state (đầy đủ thông tin: Họ tên, SĐT, Trạng thái, Vai trò, Định mức giờ, Đầu việc đảm nhận)
  const [editingUserId, setEditingUserId] = useState<string | null>(null);
  const [editUserForm, setEditUserForm] = useState<{
    fullName: string;
    phoneZalo: string;
    feeBalanceVnd: number;
    status: "ACTIVE" | "ON_LEAVE" | "INACTIVE" | "ARCHIVED";
    weeklyHoursQuota: number;
    capableTaskIds: string[];
    roles: Array<"ADMIN" | "OPERATOR" | "STAFF" | "STUDENT">;
  }>({
    fullName: "",
    phoneZalo: "",
    feeBalanceVnd: 0,
    status: "ACTIVE",
    weeklyHoursQuota: 40,
    capableTaskIds: [],
    roles: ["STAFF"],
  });

  const taskMap = new Map(tasks.map((t) => [t.id, t]));
  const taskOptions = tasks.map((t) => ({
    id: t.id,
    label: t.name,
    category: t.category || "Chung",
    subtitle: t.durationMinutes ? `${t.durationMinutes} phút` : undefined,
  }));
  const allTaskCategories = Array.from(
    new Set(tasks.map((t) => t.category || "Chung"))
  ).sort((a, b) => a.localeCompare(b, "vi"));

  function toggleCreateRole(r: "ADMIN" | "OPERATOR" | "STAFF" | "STUDENT") {
    setSelectedRoles((prev) => {
      if (prev.includes(r)) {
        return prev.length > 1 ? prev.filter((x) => x !== r) : prev;
      }
      return [...prev, r];
    });
  }

  function toggleEditRole(r: "ADMIN" | "OPERATOR" | "STAFF" | "STUDENT") {
    setEditUserForm((prev) => {
      if (prev.roles.includes(r)) {
        return prev.roles.length > 1 ? { ...prev, roles: prev.roles.filter((x) => x !== r) } : prev;
      }
      return { ...prev, roles: [...prev.roles, r] };
    });
  }

  async function handleSaveUserEdit(id: string) {
    const res = await fetch(`/api/users/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(editUserForm),
    });
    if (res.ok) {
      setEditingUserId(null);
      setNotice("Đã cập nhật thông tin tài khoản.");
      loadDirectory();
    } else {
      const err = await res.json();
      setNotice(err.error ?? "Lỗi cập nhật tài khoản");
    }
  }

  async function handleDeactivateUser(u: DirectoryUser) {
    if (!confirm(`Vô hiệu hóa / khóa tài khoản "${u.fullName}"?`)) return;
    const res = await fetch(`/api/users/${u.id}`, { method: "DELETE" });
    if (res.ok) {
      setNotice(`Đã vô hiệu hóa tài khoản ${u.fullName}.`);
      loadDirectory();
    }
  }

  async function loadDirectory() {
    const [uRes, aRes, pRes] = await Promise.all([
      fetch(`/api/users${group !== "audit" ? `?group=${group}` : ""}`).then((r) => r.json()),
      fetch("/api/audit-logs?limit=30").then((r) => r.json()),
      fetch("/api/trainer/attendance").then((r) => r.json()),
    ]);
    if (uRes.users) setUsers(uRes.users);
    if (aRes.logs) setAuditLogs(aRes.logs);
    if (pRes.pendingConfirmations) setPendingConfirmations(pRes.pendingConfirmations);
  }

  useEffect(() => {
    loadDirectory().catch(() => setNotice("Không thể tải danh mục người dùng."));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [group]);

  async function handleCreateUser(e: React.FormEvent) {
    e.preventDefault();
    setNotice("");
    const res = await fetch("/api/users", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        fullName,
        email,
        phoneZalo,
        roles: selectedRoles,
        weeklyHoursQuota: Number(weeklyQuota),
        capableTaskIds: selectedTasks,
        permissions: {
          canManageTemplates: permTemplates,
          canApproveRescheduleFee: permFee,
          canViewReportsOnly: permReportOnly,
        },
      }),
    });
    const data = await res.json();
    if (res.ok) {
      setFullName("");
      setEmail("");
      setPhoneZalo("");
      setNotice(`Đã tạo tài khoản ${data.user.fullName} (${data.user.role}) & ghi Audit Log.`);
      loadDirectory();
    } else {
      setNotice(data.error ?? "Lỗi tạo tài khoản");
    }
  }

  async function toggleStaffStatus(u: DirectoryUser) {
    const nextStatus = u.status === "ACTIVE" ? "ON_LEAVE" : "ACTIVE";
    const res = await fetch(`/api/users/${u.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status: nextStatus }),
    });
    if (res.ok) {
      setNotice(`Đã chuyển trạng thái ${u.fullName} sang ${nextStatus}.`);
      loadDirectory();
    }
  }

  async function adminConfirmSession(sessionId: string) {
    const res = await fetch("/api/trainer/attendance", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        bookedSessionId: sessionId,
        status: "COMPLETED",
        isAdminOverride: true,
      }),
    });
    if (res.ok) {
      setNotice("Admin đã xác nhận hoàn thành thay cho phiên quá hạn & ghi Audit Log.");
      loadDirectory();
    }
  }

  return (
    <div className="space-y-6">
      {pendingConfirmations.length > 0 && (
        <div className="rounded-2xl border border-rose-200 bg-rose-50 p-4 space-y-2">
          <div className="flex items-center gap-2 text-sm font-bold text-rose-900">
            <AlertTriangle className="h-4 w-4 text-rose-600" />
            Có {pendingConfirmations.length} phiên học đã kết thúc nhưng Giảng viên chưa bấm Xác nhận Hoàn thành (SRS v1.1 Mục 4A)
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            {pendingConfirmations.map((p) => (
              <div
                key={p.id}
                className="flex items-center justify-between rounded-xl bg-white p-3 border border-rose-200 text-xs"
              >
                <div>
                  <div className="font-bold text-slate-900">{p.title}</div>
                  <div className="text-slate-600">
                    HV: {p.studentName} • GV: {p.staffNames.join(", ") || "—"}
                  </div>
                  {p.overdueOver2Hours && (
                    <span className="mt-1 inline-block rounded bg-rose-100 px-1.5 py-0.5 text-[10px] font-bold text-rose-700">
                      Quá 2 giờ chưa xác nhận!
                    </span>
                  )}
                </div>
                <button
                  onClick={() => adminConfirmSession(p.id)}
                  className="inline-flex items-center gap-1 rounded-lg bg-rose-600 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-rose-700"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  Admin xác nhận thay
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {notice && (
        <div className="rounded-xl border border-indigo-200 bg-indigo-50 px-4 py-3 text-xs font-medium text-indigo-900">
          {notice}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-2">
          {[
            { id: "admin_operator", label: "1. Admin & CSKH (Operator)", icon: Shield },
            { id: "staff", label: "2. Giảng viên / Staff", icon: Users },
            { id: "audit", label: "Nhật ký hệ thống (Audit Log)", icon: FileClock },
          ].map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                onClick={() => {
                  setGroup(t.id as typeof group);
                  if (t.id === "admin_operator") setSelectedRoles(["OPERATOR"]);
                  if (t.id === "staff") setSelectedRoles(["STAFF"]);
                }}
                className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
                  group === t.id
                    ? "bg-slate-900 text-white"
                    : "border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {t.label}
              </button>
            );
          })}
        </div>

        <Link
          href="/operator"
          className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-100"
        >
          Học viên &amp; Ghi danh quản lý tại Cổng CSKH
          <ArrowRight className="h-3.5 w-3.5" />
        </Link>
      </div>

      {group === "audit" ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <h3 className="font-bold text-slate-900 mb-3 text-sm">
            Nhật ký thao tác hệ thống ({auditLogs.length})
          </h3>
          <div className="divide-y divide-slate-100 text-xs">
            {auditLogs.length === 0 ? (
              <p className="py-4 text-slate-500">Chưa có bản ghi Audit Log.</p>
            ) : (
              auditLogs.map((log) => (
                <div key={log.id} className="py-2.5 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="rounded bg-indigo-50 px-2 py-0.5 font-bold text-indigo-700 mr-2">
                      {log.action}
                    </span>
                    <span className="text-slate-700">
                      {log.targetType} ({log.targetId.slice(0, 10)}…)
                    </span>
                  </div>
                  <div className="text-slate-500">
                    {new Date(log.createdAt).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" })} (GMT+7)
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      ) : (
        <div className="grid gap-6 lg:grid-cols-3">
          <form
            onSubmit={handleCreateUser}
            className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-3"
          >
            <h3 className="font-bold text-slate-900 text-sm">Thêm tài khoản mới</h3>
            <input
              required
              placeholder="Họ và tên"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            <input
              required
              type="email"
              placeholder="Email Google"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            <input
              placeholder="SĐT / Zalo nhận nhắc lịch"
              value={phoneZalo}
              onChange={(e) => setPhoneZalo(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            <div className="space-y-1.5 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs">
              <div className="font-semibold text-slate-700">
                Vai trò nội bộ (có thể chọn nhiều vai trò cùng lúc):
              </div>
              <div className="grid grid-cols-1 gap-1.5">
                {(
                  [
                    ["ADMIN", "Quản trị viên (ADMIN)"],
                    ["OPERATOR", "Tư vấn / CSKH (OPERATOR)"],
                    ["STAFF", "Giảng viên / Mentor (STAFF)"],
                  ] as const
                ).map(([code, label]) => (
                  <label key={code} className="flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={selectedRoles.includes(code)}
                      onChange={() => toggleCreateRole(code)}
                    />
                    <span>{label}</span>
                  </label>
                ))}
              </div>
            </div>

            {(selectedRoles.includes("ADMIN") || selectedRoles.includes("OPERATOR")) && (
              <div className="space-y-1.5 rounded-xl bg-slate-50 p-3 text-xs">
                <div className="font-semibold text-slate-700">Phân quyền chi tiết:</div>
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={permTemplates}
                    onChange={(e) => setPermTemplates(e.target.checked)}
                  />
                  Được tạo / sửa Program Template
                </label>
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={permFee}
                    onChange={(e) => setPermFee(e.target.checked)}
                  />
                  Được xác nhận thu phí dời lịch
                </label>
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={permReportOnly}
                    onChange={(e) => setPermReportOnly(e.target.checked)}
                  />
                  Chỉ xem báo cáo (Read-only)
                </label>
              </div>
            )}

            {selectedRoles.includes("STAFF") && (
              <div className="space-y-2.5 rounded-xl bg-slate-50 p-3 text-xs">
                <div>
                  <label className="font-semibold text-slate-700">Định mức giờ/tuần</label>
                  <input
                    type="number"
                    min={1}
                    max={80}
                    value={weeklyQuota}
                    onChange={(e) => setWeeklyQuota(Number(e.target.value))}
                    className="mt-1 w-full rounded border border-slate-300 bg-white px-2 py-1 text-sm"
                  />
                </div>
                <SearchableCheckList
                  title="Đầu việc đảm nhận (capable_task_ids)"
                  placeholder="Tìm đầu việc theo tên hoặc danh mục..."
                  options={taskOptions}
                  selectedIds={selectedTasks}
                  showCategoryFilter
                  maxHeightClass="max-h-40"
                  onToggle={(id) =>
                    setSelectedTasks((prev) =>
                      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
                    )
                  }
                />
              </div>
            )}

            <button className="w-full rounded-lg bg-indigo-600 py-2 text-sm font-semibold text-white hover:bg-indigo-700">
              Tạo tài khoản
            </button>
          </form>

          {(() => {
            const q = userSearch.trim().toLowerCase();
            const filteredUsers = users.filter((u) => {
              if (statusFilter && u.status !== statusFilter) return false;
              const capIds = Array.isArray(u.staffProfile?.capableTaskIds)
                ? u.staffProfile!.capableTaskIds
                : [];
              if (taskCategoryFilter) {
                const hasCat = capIds.some(
                  (tid) => (taskMap.get(tid)?.category || "Chung") === taskCategoryFilter
                );
                if (!hasCat) return false;
              }
              if (!q) return true;
              const taskNamesText = capIds
                .map((tid) => taskMap.get(tid)?.name ?? "")
                .join(" ")
                .toLowerCase();
              return (
                u.fullName.toLowerCase().includes(q) ||
                u.email.toLowerCase().includes(q) ||
                (u.phoneZalo ?? "").toLowerCase().includes(q) ||
                taskNamesText.includes(q)
              );
            });
            const totalPages = Math.max(1, Math.ceil(filteredUsers.length / USERS_PER_PAGE));
            const safePage = Math.min(userPage, totalPages);
            const pagedUsers = filteredUsers.slice(
              (safePage - 1) * USERS_PER_PAGE,
              safePage * USERS_PER_PAGE
            );

            return (
          <div className="lg:col-span-2 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-bold text-slate-900 text-sm">
                Danh sách ({filteredUsers.length}/{users.length})
              </h3>
              <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                {[
                  { id: "", label: "Tất cả" },
                  { id: "ACTIVE", label: "Hoạt động" },
                  { id: "ON_LEAVE", label: "On Leave" },
                  { id: "INACTIVE", label: "Đã khóa" },
                ].map((st) => (
                  <button
                    key={st.id}
                    type="button"
                    onClick={() => {
                      setStatusFilter(st.id);
                      setUserPage(1);
                    }}
                    className={`rounded-full px-2.5 py-0.5 font-semibold transition ${
                      statusFilter === st.id
                        ? "bg-indigo-600 text-white"
                        : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                    }`}
                  >
                    {st.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 text-xs">
              <div className="relative flex-1 min-w-[200px]">
                <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-2" />
                <input
                  value={userSearch}
                  onChange={(e) => {
                    setUserSearch(e.target.value);
                    setUserPage(1);
                  }}
                  placeholder="Tìm theo tên, email, SĐT hoặc tên đầu việc đảm nhận..."
                  className="w-full rounded-lg border border-slate-300 pl-8 pr-3 py-1.5"
                />
              </div>
              {group === "staff" && allTaskCategories.length > 0 && (
                <select
                  value={taskCategoryFilter}
                  onChange={(e) => {
                    setTaskCategoryFilter(e.target.value);
                    setUserPage(1);
                  }}
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
                >
                  <option value="">Tất cả nhóm đầu việc</option>
                  {allTaskCategories.map((c) => (
                    <option key={c} value={c}>
                      Nhóm: {c}
                    </option>
                  ))}
                </select>
              )}
            </div>

            <div className="divide-y divide-slate-100">
              {pagedUsers.length === 0 ? (
                <p className="py-6 text-center text-xs text-slate-500">
                  Không tìm thấy nhân sự nào khớp bộ lọc.
                </p>
              ) : (
              pagedUsers.map((u) => {
                const uRoles = u.roles && u.roles.length > 0 ? u.roles : [u.role];
                const isStaff = uRoles.includes("STAFF") || Boolean(u.staffProfile);
                const isStudent = uRoles.includes("STUDENT");
                const capTaskIds = Array.isArray(u.staffProfile?.capableTaskIds)
                  ? u.staffProfile!.capableTaskIds
                  : [];
                return (
                <div key={u.id} className="py-3.5 space-y-2.5">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1 flex-1 min-w-[240px]">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-bold text-sm text-slate-900">{u.fullName}</span>
                        {uRoles.map((r) => (
                          <span
                            key={r}
                            className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                              r === "ADMIN"
                                ? "bg-indigo-100 text-indigo-800"
                                : r === "STAFF"
                                ? "bg-sky-100 text-sky-800"
                                : "bg-slate-100 text-slate-700"
                            }`}
                          >
                            {r}
                          </span>
                        ))}
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                            u.status === "ACTIVE"
                              ? "bg-emerald-50 text-emerald-700"
                              : "bg-amber-50 text-amber-800"
                          }`}
                        >
                          {u.status}
                        </span>
                        {u.bookingLocked && (
                          <span className="rounded-full bg-rose-50 px-2 py-0.5 text-[10px] font-bold text-rose-700">
                            Đã khóa đặt lịch
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-slate-500">
                        {u.email} {u.phoneZalo ? `• Zalo/SĐT: ${u.phoneZalo}` : ""}
                      </div>
                      {isStaff && u.staffProfile && (
                        <>
                          <div className="text-[11px] text-slate-600">
                            Định mức: <strong>{u.staffProfile.weeklyHoursQuota ?? 40}h/tuần</strong> •{" "}
                            Đảm nhận: <strong>{capTaskIds.length} đầu việc</strong> •{" "}
                            Google Calendar:{" "}
                            <strong
                              className={
                                u.staffProfile.calendarConnectionStatus === "CONNECTED"
                                  ? "text-emerald-700"
                                  : "text-rose-600"
                              }
                            >
                              {u.staffProfile.calendarConnectionStatus ?? "CONNECTED"}
                            </strong>
                          </div>
                          {/* Hiển thị chi tiết các đầu việc nhân sự đảm nhận ngay trên thẻ danh sách */}
                          <div className="flex flex-wrap gap-1 pt-0.5">
                            {capTaskIds.length === 0 ? (
                              <span className="text-[11px] italic text-amber-700">
                                Chưa gán đầu việc đảm nhận — bấm Sửa để phân công
                              </span>
                            ) : (
                              capTaskIds.map((tid) => {
                                const tInfo = taskMap.get(tid);
                                return (
                                  <span
                                    key={tid}
                                    className="inline-flex items-center gap-1 rounded-md border border-indigo-100 bg-indigo-50/70 px-2 py-0.5 text-[11px] text-indigo-900"
                                  >
                                    {tInfo?.category && (
                                      <span className="rounded bg-white px-1 text-[9px] font-bold text-indigo-700">
                                        {tInfo.category}
                                      </span>
                                    )}
                                    <span>{tInfo?.name ?? tid}</span>
                                  </span>
                                );
                              })
                            )}
                          </div>
                        </>
                      )}
                      {isStudent && (
                        <div className="text-[11px] text-slate-600">
                          Gói đã mua: <strong>{u.enrollments.length}</strong> • Công nợ:{" "}
                          <strong>{u.feeBalanceVnd.toLocaleString("vi-VN")} VND</strong>
                        </div>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {isStaff && (
                        <button
                          onClick={() => toggleStaffStatus(u)}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                        >
                          <RefreshCw className="h-3.5 w-3.5" />
                          {u.status === "ACTIVE" ? "Đặt On Leave" : "Kích hoạt lại"}
                        </button>
                      )}
                      <button
                        onClick={() => {
                          setEditingUserId(u.id);
                          setEditUserForm({
                            fullName: u.fullName,
                            phoneZalo: u.phoneZalo ?? "",
                            feeBalanceVnd: u.feeBalanceVnd ?? 0,
                            status: u.status,
                            weeklyHoursQuota: u.staffProfile?.weeklyHoursQuota ?? 40,
                            capableTaskIds: capTaskIds,
                            roles: uRoles,
                          });
                        }}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                      >
                        <Pencil className="h-3 w-3" /> Sửa
                      </button>
                      <button
                        onClick={() => handleDeactivateUser(u)}
                        className="inline-flex items-center gap-1 rounded-lg border border-rose-200 px-2.5 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-50"
                      >
                        <Trash2 className="h-3 w-3" /> Xóa
                      </button>
                    </div>
                  </div>

                  {/* Form Sửa đầy đủ thông tin nhân sự & đầu việc đảm nhận */}
                  {editingUserId === u.id && (
                    <div className="space-y-3 rounded-xl bg-slate-50 p-3.5 text-xs border border-indigo-200">
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-indigo-950">
                          Chỉnh sửa hồ sơ: {u.fullName} ({u.email})
                        </span>
                        <span className="text-[11px] text-slate-500">ID: {u.id.slice(0, 10)}</span>
                      </div>

                      <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
                        <div>
                          <label className="block font-semibold text-slate-700 mb-1">Họ và tên</label>
                          <input
                            value={editUserForm.fullName}
                            onChange={(e) => setEditUserForm((p) => ({ ...p, fullName: e.target.value }))}
                            className="w-full rounded border border-slate-300 bg-white px-2 py-1.5"
                          />
                        </div>
                        <div>
                          <label className="block font-semibold text-slate-700 mb-1">SĐT / Zalo</label>
                          <input
                            value={editUserForm.phoneZalo}
                            onChange={(e) => setEditUserForm((p) => ({ ...p, phoneZalo: e.target.value }))}
                            className="w-full rounded border border-slate-300 bg-white px-2 py-1.5"
                          />
                        </div>
                        <div>
                          <label className="block font-semibold text-slate-700 mb-1">Trạng thái</label>
                          <select
                            value={editUserForm.status}
                            onChange={(e) =>
                              setEditUserForm((p) => ({
                                ...p,
                                status: e.target.value as typeof p.status,
                              }))
                            }
                            className="w-full rounded border border-slate-300 bg-white px-2 py-1.5"
                          >
                            <option value="ACTIVE">ACTIVE (Hoạt động)</option>
                            <option value="ON_LEAVE">ON_LEAVE (Nghỉ phép)</option>
                            <option value="INACTIVE">INACTIVE (Khóa)</option>
                          </select>
                        </div>
                        <div>
                          <label className="block font-semibold text-slate-700 mb-1">Định mức giờ/tuần</label>
                          <input
                            type="number"
                            min={1}
                            max={80}
                            value={editUserForm.weeklyHoursQuota}
                            onChange={(e) =>
                              setEditUserForm((p) => ({ ...p, weeklyHoursQuota: Number(e.target.value) }))
                            }
                            className="w-full rounded border border-slate-300 bg-white px-2 py-1.5"
                          />
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-3">
                        <span className="font-semibold text-slate-700">Vai trò kiêm nhiệm:</span>
                        {(["ADMIN", "OPERATOR", "STAFF"] as const).map((rCode) => (
                          <label key={rCode} className="flex items-center gap-1 font-medium cursor-pointer">
                            <input
                              type="checkbox"
                              checked={editUserForm.roles.includes(rCode)}
                              onChange={() => toggleEditRole(rCode)}
                            />
                            {rCode}
                          </label>
                        ))}
                      </div>

                      {editUserForm.roles.includes("STAFF") && (
                        <>
                          <SearchableCheckList
                            title="Đầu việc đảm nhận (capable_task_ids)"
                            placeholder="Tìm đầu việc để gán/gỡ cho nhân sự..."
                            options={taskOptions}
                            selectedIds={editUserForm.capableTaskIds}
                            showCategoryFilter
                            maxHeightClass="max-h-44"
                            onToggle={(tid) =>
                              setEditUserForm((prev) => ({
                                ...prev,
                                capableTaskIds: prev.capableTaskIds.includes(tid)
                                  ? prev.capableTaskIds.filter((x) => x !== tid)
                                  : [...prev.capableTaskIds, tid],
                              }))
                            }
                          />
                          <StaffWorkingHoursEditor
                            staffId={u.id}
                            staffName={u.fullName}
                            initialWorkingHours={u.staffProfile?.weeklyWorkingHours}
                            initialRestBlocks={u.staffProfile?.mandatoryRestBlocks}
                            onSaved={() => void loadDirectory()}
                          />
                        </>
                      )}

                      <div className="flex items-center gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => handleSaveUserEdit(u.id)}
                          className="rounded-lg bg-indigo-600 px-4 py-1.5 font-semibold text-white hover:bg-indigo-700"
                        >
                          Lưu thay đổi
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingUserId(null)}
                          className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-slate-600"
                        >
                          Hủy
                        </button>
                      </div>
                    </div>
                  )}
                </div>
                );
              })
              )}
            </div>

            {totalPages > 1 && (
              <div className="flex items-center justify-between border-t border-slate-100 pt-3 text-xs text-slate-600">
                <span>
                  Trang {safePage}/{totalPages} • Tổng {filteredUsers.length} tài khoản
                </span>
                <div className="flex gap-2">
                  <button
                    disabled={safePage <= 1}
                    onClick={() => setUserPage((p) => Math.max(1, p - 1))}
                    className="rounded-lg border border-slate-300 px-3 py-1 disabled:opacity-40"
                  >
                    Trang trước
                  </button>
                  <button
                    disabled={safePage >= totalPages}
                    onClick={() => setUserPage((p) => Math.min(totalPages, p + 1))}
                    className="rounded-lg border border-slate-300 px-3 py-1 disabled:opacity-40"
                  >
                    Trang sau
                  </button>
                </div>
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
