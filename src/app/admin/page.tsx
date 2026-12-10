"use client";

import { useEffect, useState } from "react";
import { Plus, Video, Layers, Briefcase, Settings2, CalendarDays, Trash2, Users, Pencil, BellRing, Search } from "lucide-react";
import { AdminUserDirectory } from "@/components/AdminUserDirectory";
import { AdminRemindersPanel } from "@/components/AdminRemindersPanel";
import { SearchableCheckList } from "@/components/SearchableCheckList";
import {
  AdminTaskCategoriesPanel,
  type TaskCategoryItem,
} from "@/components/AdminTaskCategoriesPanel";

const DEFAULT_TASK_CATEGORIES = [
  "Onboarding",
  "Coaching 1:1",
  "Kỹ thuật / Cài đặt",
  "Group Workshop",
  "Vận hành",
  "Chung",
];

interface TaskItem {
  id: string;
  name: string;
  category: string;
  description: string;
  durationMinutes: number;
  bufferMinutes: number;
  requiredSkillTags: string[];
}

interface ZoomRoom {
  id: string;
  label: string;
  meetingUrl: string;
  meetingId: string;
  passcode: string;
  capacityTier: number;
  status: string;
}

interface ProgramTemplate {
  id: string;
  name: string;
  tier: string;
  durationPreset: string;
  maxSessionsPerWeek: number;
  minHoursBetweenSessions: number;
  freeRescheduleLimit: number;
  templateSessions: Array<{
    id: string;
    sequenceOrder: number;
    title: string;
    sessionMode: string;
    taskIds?: string[];
    executionType?: string;
  }>;
}

interface MasterEventItem {
  id: string;
  title: string;
  eventType: string;
  allowedTiers: string[];
  startTimeUtc: string;
  endTimeUtc: string;
  maxCapacity: number;
  tasks?: Array<{ id: string; name: string; durationMinutes: number }>;
  trainers?: Array<{ id: string; fullName: string }>;
  zoom?: { label: string } | null;
  _count?: { bookedSessions: number };
}

export default function AdminPage() {
  const [tab, setTab] = useState<"users" | "tasks" | "zoom" | "templates" | "events" | "reminders">("users");
  const [tasksSubTab, setTasksSubTab] = useState<"list" | "categories">("list");
  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [savedCategories, setSavedCategories] = useState<TaskCategoryItem[]>([]);
  const [rooms, setRooms] = useState<ZoomRoom[]>([]);
  const [maxConcurrentZoom, setMaxConcurrentZoom] = useState<number>(5);
  const [templates, setTemplates] = useState<ProgramTemplate[]>([]);
  const [events, setEvents] = useState<MasterEventItem[]>([]);
  const [staffOptions, setStaffOptions] = useState<Array<{ id: string; fullName: string }>>([]);
  const [message, setMessage] = useState<string>("");

  // Task form (chọn danh mục đã lưu HOẶC nhập danh mục mới)
  const [taskName, setTaskName] = useState("");
  const [taskCategory, setTaskCategory] = useState("Coaching 1:1");
  const [taskNewCategory, setTaskNewCategory] = useState("");
  const [taskDescription, setTaskDescription] = useState("");
  const [taskDuration, setTaskDuration] = useState(60);
  const [taskBuffer, setTaskBuffer] = useState(15);

  // Tìm kiếm, lọc nhanh theo nhóm/trạng thái & phân trang cho các tab Admin
  const [taskSearch, setTaskSearch] = useState("");
  const [taskCatFilter, setTaskCatFilter] = useState("");
  const [taskPage, setTaskPage] = useState(1);

  const [zoomSearch, setZoomSearch] = useState("");
  const [zoomTierFilter, setZoomTierFilter] = useState("");
  const [zoomPage, setZoomPage] = useState(1);

  const [tplSearch, setTplSearch] = useState("");
  const [tplTierFilter, setTplTierFilter] = useState("");
  const [tplPage, setTplPage] = useState(1);

  const [evtSearch, setEvtSearch] = useState("");
  const [evtTypeFilter, setEvtTypeFilter] = useState("");
  const [evtPage, setEvtPage] = useState(1);

  // Zoom form
  const [zoomLabel, setZoomLabel] = useState("");
  const [zoomUrl, setZoomUrl] = useState("https://zoom.us/j/");
  const [zoomId, setZoomId] = useState("");
  const [zoomPasscode, setZoomPasscode] = useState("");
  const [zoomHostKey, setZoomHostKey] = useState("");
  const [zoomTier, setZoomTier] = useState<100 | 300 | 500>(100);

  // Template builder form (FR-04)
  const [tplName, setTplName] = useState("");
  const [tplTier, setTplTier] = useState<"COMMUNITY" | "PRO" | "ELITE" | "COACHING" | "ONBOARDING">("PRO");
  const [tplDuration, setTplDuration] = useState<"W4" | "W8" | "M3" | "M6" | "M12">("W8");
  const [tplMaxPerWeek, setTplMaxPerWeek] = useState(2);
  const [tplMinHours, setTplMinHours] = useState(24);
  const [tplFreeReschedule, setTplFreeReschedule] = useState(2);
  const [tplSessions, setTplSessions] = useState<
    Array<{
      title: string;
      sessionMode: "ONE_ON_ONE" | "GROUP_RECURRING";
      taskIds: string[];
      executionType: "SEQUENTIAL" | "PARALLEL";
    }>
  >([{ title: "Buổi 1: Kickoff & Đánh giá đầu vào", sessionMode: "ONE_ON_ONE", taskIds: [], executionType: "SEQUENTIAL" }]);

  // Master Event form
  const [evtTitle, setEvtTitle] = useState("");
  const [evtType, setEvtType] = useState<"GROUP_RECURRING" | "COHORT_EVENT">("GROUP_RECURRING");
  const [evtStart, setEvtStart] = useState("");
  const [evtEnd, setEvtEnd] = useState("");
  const [evtZoomId, setEvtZoomId] = useState("");
  const [evtCapacity, setEvtCapacity] = useState(30);
  const [evtTiers, setEvtTiers] = useState<string[]>(["PRO", "ELITE"]);
  const [evtTaskIds, setEvtTaskIds] = useState<string[]>([]);
  const [evtTrainerIds, setEvtTrainerIds] = useState<string[]>([]);

  // Inline Edit states for Task / Zoom / Template / Event cards
  const [editingTaskId, setEditingTaskId] = useState<string | null>(null);
  const [editTaskForm, setEditTaskForm] = useState({
    name: "",
    category: "Chung",
    newCategory: "",
    description: "",
    durationMinutes: 60,
    bufferMinutes: 10,
  });
  const [editingZoomId, setEditingZoomId] = useState<string | null>(null);
  const [editZoomForm, setEditZoomForm] = useState({ label: "", passcode: "", capacityTier: 100 as 100 | 300 | 500 });
  const [editingTplId, setEditingTplId] = useState<string | null>(null);
  const [editTplForm, setEditTplForm] = useState({ name: "", tier: "PRO", maxSessionsPerWeek: 2, freeRescheduleLimit: 2 });
  const [editingEvtId, setEditingEvtId] = useState<string | null>(null);
  const [editEvtForm, setEditEvtForm] = useState({ title: "", maxCapacity: 30 });

  async function handleSaveTaskEdit(id: string) {
    const resolvedCategory = editTaskForm.newCategory.trim() || editTaskForm.category || "Chung";
    const res = await fetch(`/api/tasks/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: editTaskForm.name,
        category: resolvedCategory,
        description: editTaskForm.description,
        durationMinutes: editTaskForm.durationMinutes,
        bufferMinutes: editTaskForm.bufferMinutes,
      }),
    });
    if (res.ok) {
      setEditingTaskId(null);
      setMessage("Đã cập nhật đầu việc.");
      loadAll();
    } else {
      const err = await res.json();
      setMessage(err.error ?? "Lỗi cập nhật đầu việc");
    }
  }

  async function handleDeleteTask(id: string) {
    if (!confirm("Xóa đầu việc này khỏi Kho đầu việc?")) return;
    const res = await fetch(`/api/tasks/${id}`, { method: "DELETE" });
    const data = await res.json();
    if (res.ok) {
      setMessage("Đã xóa đầu việc.");
      loadAll();
    } else {
      setMessage(data.error ?? "Không thể xóa đầu việc");
    }
  }

  async function handleSaveZoomEdit(id: string) {
    const res = await fetch(`/api/zoom-pool/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(editZoomForm),
    });
    if (res.ok) {
      setEditingZoomId(null);
      setMessage("Đã cập nhật phòng One Zoom.");
      loadAll();
    } else {
      const err = await res.json();
      setMessage(err.error ?? "Lỗi cập nhật phòng Zoom");
    }
  }

  async function handleDeleteZoom(id: string) {
    if (!confirm("Xóa phòng One Zoom này?")) return;
    const res = await fetch(`/api/zoom-pool/${id}`, { method: "DELETE" });
    if (res.ok) {
      setMessage("Đã xóa phòng One Zoom.");
      loadAll();
    } else {
      const err = await res.json();
      setMessage(err.error ?? "Không thể xóa phòng Zoom");
    }
  }

  async function handleSaveTplEdit(id: string) {
    const res = await fetch(`/api/templates/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(editTplForm),
    });
    if (res.ok) {
      setEditingTplId(null);
      setMessage("Đã cập nhật Program Template.");
      loadAll();
    } else {
      const err = await res.json();
      setMessage(err.error ?? "Lỗi cập nhật Template");
    }
  }

  async function handleDeleteTpl(id: string) {
    if (!confirm("Xóa Program Template này?")) return;
    const res = await fetch(`/api/templates/${id}`, { method: "DELETE" });
    const data = await res.json();
    if (res.ok) {
      setMessage("Đã xóa Program Template.");
      loadAll();
    } else {
      setMessage(data.error ?? "Không thể xóa Template");
    }
  }

  async function handleSaveEvtEdit(id: string) {
    const res = await fetch(`/api/master-events/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(editEvtForm),
    });
    if (res.ok) {
      setEditingEvtId(null);
      setMessage("Đã cập nhật Sự kiện định kỳ.");
      loadAll();
    } else {
      const err = await res.json();
      setMessage(err.error ?? "Lỗi cập nhật sự kiện");
    }
  }

  async function handleDeleteEvt(id: string) {
    if (!confirm("Xóa Sự kiện định kỳ này?")) return;
    const res = await fetch(`/api/master-events/${id}`, { method: "DELETE" });
    if (res.ok) {
      setMessage("Đã xóa Sự kiện định kỳ.");
      loadAll();
    } else {
      const err = await res.json();
      setMessage(err.error ?? "Không thể xóa sự kiện");
    }
  }

  async function loadAll() {
    try {
      const [tRes, catRes, zRes, tplRes, evtRes, staffRes] = await Promise.all([
        fetch("/api/tasks?limit=200").then((r) => r.json()),
        fetch("/api/task-categories?limit=200").then((r) => r.json()),
        fetch("/api/zoom-pool?limit=200").then((r) => r.json()),
        fetch("/api/templates?limit=200").then((r) => r.json()),
        fetch("/api/master-events?limit=200").then((r) => r.json()),
        fetch("/api/staff?limit=200").then((r) => r.json()),
      ]);
      if (catRes.categories) setSavedCategories(catRes.categories);
      if (tRes.tasks) {
        setTasks(tRes.tasks);
        if (tRes.tasks[0]) {
          setTplSessions((prev) =>
            prev.map((s) => (s.taskIds.length > 0 ? s : { ...s, taskIds: [tRes.tasks[0].id] }))
          );
        }
      }
      if (zRes.rooms) setRooms(zRes.rooms);
      if (zRes.maxConcurrentZoom) setMaxConcurrentZoom(zRes.maxConcurrentZoom);
      if (tplRes.templates) setTemplates(tplRes.templates);
      if (evtRes.events) setEvents(evtRes.events);
      if (staffRes.staff) setStaffOptions(staffRes.staff);
    } catch {
      setMessage("Chưa kết nối PostgreSQL — hãy cấu hình DATABASE_URL và chạy prisma db push + db:seed.");
    }
  }

  useEffect(() => {
    loadAll();
  }, []);

  async function handleCreateTask(e: React.FormEvent) {
    e.preventDefault();
    setMessage("");
    const resolvedCategory = taskNewCategory.trim() || taskCategory || "Chung";
    const res = await fetch("/api/tasks", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: taskName,
        category: resolvedCategory,
        description: taskDescription.trim(),
        durationMinutes: Number(taskDuration),
        bufferMinutes: Number(taskBuffer),
      }),
    });
    if (res.ok) {
      setTaskName("");
      setTaskNewCategory("");
      setTaskDescription("");
      setTaskCategory(resolvedCategory);
      setMessage(`Đã thêm đầu việc mới vào danh mục "${resolvedCategory}" (FR-01).`);
      loadAll();
    } else {
      const err = await res.json();
      setMessage(err.error ?? "Lỗi tạo đầu việc");
    }
  }

  async function handleCreateZoom(e: React.FormEvent) {
    e.preventDefault();
    setMessage("");
    const res = await fetch("/api/zoom-pool", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        label: zoomLabel,
        meetingUrl: zoomUrl,
        meetingId: zoomId,
        passcode: zoomPasscode,
        hostKey: zoomHostKey,
        capacityTier: zoomTier,
      }),
    });
    if (res.ok) {
      setZoomLabel("");
      setZoomId("");
      setZoomPasscode("");
      setZoomHostKey("");
      setMessage("Đã thêm link One Zoom (Host Key đã được mã hóa AES-256-GCM).");
      loadAll();
    } else {
      const err = await res.json();
      setMessage(err.error ?? "Lỗi thêm phòng Zoom");
    }
  }

  async function handleUpdateMaxZoom() {
    const res = await fetch("/api/zoom-pool", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ maxConcurrentZoom: Number(maxConcurrentZoom) }),
    });
    if (res.ok) setMessage(`Đã cập nhật MAX_CONCURRENT_ZOOM = ${maxConcurrentZoom}`);
  }

  async function handleCreateTemplate(e: React.FormEvent) {
    e.preventDefault();
    setMessage("");
    const res = await fetch("/api/templates", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: tplName,
        tier: tplTier,
        durationPreset: tplDuration,
        maxSessionsPerWeek: Number(tplMaxPerWeek),
        minHoursBetweenSessions: Number(tplMinHours),
        freeRescheduleLimit: Number(tplFreeReschedule),
        autoCohortTiers:
          tplTier === "ELITE"
            ? ["COMMUNITY", "PRO", "ELITE"]
            : tplTier === "PRO"
            ? ["COMMUNITY", "PRO"]
            : [tplTier, "COMMUNITY"],
        sessions: tplSessions.map((s, idx) => ({
          sequenceOrder: idx + 1,
          title: s.title,
          sessionMode: s.sessionMode,
          taskIds: s.taskIds.length > 0 ? s.taskIds : tasks[0] ? [tasks[0].id] : [],
          executionType: s.executionType,
        })),
      }),
    });
    if (res.ok) {
      setTplName("");
      setMessage("Đã tạo Program Template mới (FR-04).");
      loadAll();
    } else {
      const err = await res.json();
      setMessage(err.error ?? "Lỗi tạo Program Template");
    }
  }

  async function handleCreateMasterEvent(e: React.FormEvent) {
    e.preventDefault();
    setMessage("");
    const res = await fetch("/api/master-events", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        title: evtTitle,
        eventType: evtType,
        allowedTiers: evtTiers,
        taskIds: evtTaskIds,
        trainerIds: evtTrainerIds,
        startTimeUtc: new Date(evtStart).toISOString(),
        endTimeUtc: new Date(evtEnd).toISOString(),
        zoomId: evtZoomId || undefined,
        maxCapacity: Number(evtCapacity),
      }),
    });
    if (res.ok) {
      setEvtTitle("");
      setEvtTaskIds([]);
      setEvtTrainerIds([]);
      setMessage("Đã tạo Sự kiện định kỳ kèm Đầu việc mặc định & đồng bộ lên Lịch chung.");
      loadAll();
    } else {
      const err = await res.json();
      setMessage(err.error ?? "Lỗi tạo sự kiện");
    }
  }

  function toggleSessionTask(sessionIdx: number, taskId: string) {
    setTplSessions((prev) =>
      prev.map((item, i) => {
        if (i !== sessionIdx) return item;
        const exists = item.taskIds.includes(taskId);
        return {
          ...item,
          taskIds: exists ? item.taskIds.filter((id) => id !== taskId) : [...item.taskIds, taskId],
        };
      })
    );
  }

  function toggleEvtTier(tier: string) {
    setEvtTiers((prev) =>
      prev.includes(tier) ? prev.filter((t) => t !== tier) : [...prev, tier]
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Cổng Quản Trị (Admin)</h1>
          <p className="text-sm text-slate-500">
            Cấu hình Kho việc (FR-01), Kho One Zoom (FR-03), Program Templates (FR-04) &amp; Sự kiện định kỳ.
          </p>
        </div>

        <div className="flex flex-wrap rounded-xl border border-slate-200 bg-white p-1">
          {[
            { id: "users", label: "Con người & Audit Log", icon: Users },
            { id: "tasks", label: "Kho đầu việc", icon: Briefcase },
            { id: "zoom", label: "Kho One Zoom", icon: Video },
            { id: "templates", label: "Program Templates", icon: Layers },
            { id: "events", label: "Sự kiện định kỳ", icon: CalendarDays },
            { id: "reminders", label: "Nhắc lịch (FR-12)", icon: BellRing },
          ].map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                onClick={() => setTab(item.id as typeof tab)}
                className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                  tab === item.id
                    ? "bg-indigo-600 text-white"
                    : "text-slate-600 hover:bg-slate-100"
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {item.label}
              </button>
            );
          })}
        </div>
      </div>

      {message && (
        <div className="rounded-xl border border-indigo-200 bg-indigo-50 px-4 py-3 text-sm text-indigo-800">
          {message}
        </div>
      )}

      {tab === "users" && <AdminUserDirectory tasks={tasks} />}

      {tab === "reminders" && <AdminRemindersPanel />}

      {tab === "tasks" && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex rounded-xl border border-slate-200 bg-white p-1">
              <button
                type="button"
                onClick={() => setTasksSubTab("list")}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                  tasksSubTab === "list"
                    ? "bg-indigo-600 text-white"
                    : "text-slate-600 hover:bg-slate-100"
                }`}
              >
                Danh sách Đầu việc ({tasks.length})
              </button>
              <button
                type="button"
                onClick={() => setTasksSubTab("categories")}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                  tasksSubTab === "categories"
                    ? "bg-indigo-600 text-white"
                    : "text-slate-600 hover:bg-slate-100"
                }`}
              >
                Quản lý Danh mục ({savedCategories.length})
              </button>
            </div>
          </div>

          {tasksSubTab === "categories" ? (
            <AdminTaskCategoriesPanel onChanged={() => void loadAll()} />
          ) : (
        <div className="grid gap-6 lg:grid-cols-3">
          <form
            onSubmit={handleCreateTask}
            className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-4 self-start"
          >
            <h2 className="font-bold text-slate-900 flex items-center gap-2">
              <Plus className="h-4 w-4 text-indigo-600" />
              Thêm đầu việc tiêu chuẩn
            </h2>
            <div>
              <label className="block text-xs font-medium text-slate-700">Tên đầu việc</label>
              <input
                required
                value={taskName}
                onChange={(e) => setTaskName(e.target.value)}
                placeholder="VD: Coaching 1:1 Review KPI"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50/70 p-3">
              <div>
                <label className="block text-xs font-medium text-slate-700">
                  Chọn danh mục đã lưu
                </label>
                <select
                  value={taskCategory}
                  onChange={(e) => setTaskCategory(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                >
                  {Array.from(
                    new Set([
                      ...savedCategories.map((c) => c.name),
                      ...DEFAULT_TASK_CATEGORIES,
                      ...tasks.map((t) => t.category || "Chung"),
                    ])
                  )
                    .sort((a, b) => a.localeCompare(b, "vi"))
                    .map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-600">
                  Hoặc nhập danh mục mới (để trống sẽ dùng danh mục chọn ở trên)
                </label>
                <input
                  value={taskNewCategory}
                  onChange={(e) => setTaskNewCategory(e.target.value)}
                  placeholder="Nhập tên danh mục mới (tự động lưu)..."
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Mô tả ngắn</label>
              <input
                value={taskDescription}
                onChange={(e) => setTaskDescription(e.target.value)}
                placeholder="Mô tả chi tiết đầu việc (tùy chọn)"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700">Thời lượng (phút)</label>
                <input
                  type="number"
                  min={15}
                  max={300}
                  value={taskDuration}
                  onChange={(e) => setTaskDuration(Number(e.target.value))}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">Đệm chuyển ca (phút)</label>
                <input
                  type="number"
                  min={0}
                  max={60}
                  value={taskBuffer}
                  onChange={(e) => setTaskBuffer(Number(e.target.value))}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
            </div>
            <button className="w-full rounded-lg bg-indigo-600 py-2 text-sm font-semibold text-white hover:bg-indigo-700">
              Lưu đầu việc
            </button>
          </form>

          {(() => {
            const taskCats = Array.from(new Set(tasks.map((t) => t.category || "Chung"))).sort((a, b) =>
              a.localeCompare(b, "vi")
            );
            const q = taskSearch.trim().toLowerCase();
            const filteredTasks = tasks.filter((t) => {
              const cat = t.category || "Chung";
              if (taskCatFilter && cat !== taskCatFilter) return false;
              if (!q) return true;
              return (
                t.name.toLowerCase().includes(q) ||
                (t.description ?? "").toLowerCase().includes(q) ||
                cat.toLowerCase().includes(q)
              );
            });
            const perPage = 8;
            const totalPages = Math.max(1, Math.ceil(filteredTasks.length / perPage));
            const safePage = Math.min(taskPage, totalPages);
            const pagedTasks = filteredTasks.slice((safePage - 1) * perPage, safePage * perPage);

            return (
          <div className="lg:col-span-2 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-bold text-slate-900">
                Danh sách Kho đầu việc ({filteredTasks.length}/{tasks.length})
              </h2>
              <div className="relative min-w-[200px] flex-1 max-w-xs">
                <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-2" />
                <input
                  value={taskSearch}
                  onChange={(e) => {
                    setTaskSearch(e.target.value);
                    setTaskPage(1);
                  }}
                  placeholder="Tìm đầu việc, mô tả, danh mục..."
                  className="w-full rounded-lg border border-slate-300 pl-8 pr-3 py-1 text-xs"
                />
              </div>
            </div>

            <div className="flex flex-wrap gap-1.5 text-[11px]">
              <button
                type="button"
                onClick={() => {
                  setTaskCatFilter("");
                  setTaskPage(1);
                }}
                className={`rounded-full px-2.5 py-0.5 font-semibold transition ${
                  taskCatFilter === ""
                    ? "bg-indigo-600 text-white"
                    : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                }`}
              >
                Tất cả ({tasks.length})
              </button>
              {taskCats.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => {
                    setTaskCatFilter(cat === taskCatFilter ? "" : cat);
                    setTaskPage(1);
                  }}
                  className={`rounded-full px-2.5 py-0.5 font-semibold transition ${
                    taskCatFilter === cat
                      ? "bg-indigo-600 text-white"
                      : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                  }`}
                >
                  {cat} ({tasks.filter((t) => (t.category || "Chung") === cat).length})
                </button>
              ))}
            </div>

            <div className="divide-y divide-slate-100">
              {pagedTasks.length === 0 ? (
                <p className="py-6 text-sm text-slate-500">Không có đầu việc nào khớp bộ lọc.</p>
              ) : (
                pagedTasks.map((t) => (
                  <div key={t.id} className="py-3 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="rounded-md bg-purple-50 border border-purple-200 px-2 py-0.5 text-[10px] font-bold text-purple-700">
                            {t.category || "Chung"}
                          </span>
                          <span className="font-semibold text-sm text-slate-900">{t.name}</span>
                        </div>
                        <div className="text-xs text-slate-500 mt-0.5">{t.description || "Đầu việc chuẩn"}</div>
                      </div>
                      <div className="flex items-center gap-2 text-xs">
                        <span className="rounded-full bg-indigo-50 px-2.5 py-1 font-semibold text-indigo-700">
                          {t.durationMinutes} phút
                        </span>
                        <span className="rounded-full bg-slate-100 px-2.5 py-1 text-slate-600">
                          Buffer {t.bufferMinutes}p
                        </span>
                        <button
                          onClick={() => {
                            setEditingTaskId(t.id);
                            setEditTaskForm({
                              name: t.name,
                              category: t.category || "Chung",
                              newCategory: "",
                              description: t.description || "",
                              durationMinutes: t.durationMinutes,
                              bufferMinutes: t.bufferMinutes,
                            });
                          }}
                          className="rounded-lg border border-slate-300 px-2 py-1 text-slate-700 hover:bg-slate-50 inline-flex items-center gap-1"
                        >
                          <Pencil className="h-3 w-3" /> Sửa
                        </button>
                        <button
                          onClick={() => handleDeleteTask(t.id)}
                          className="rounded-lg border border-rose-200 px-2 py-1 text-rose-700 hover:bg-rose-50 inline-flex items-center gap-1"
                        >
                          <Trash2 className="h-3 w-3" /> Xóa
                        </button>
                      </div>
                    </div>
                    {editingTaskId === t.id && (
                      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4 rounded-xl bg-slate-50 p-3 text-xs border border-indigo-200">
                        <input
                          value={editTaskForm.name}
                          onChange={(e) => setEditTaskForm((p) => ({ ...p, name: e.target.value }))}
                          placeholder="Tên đầu việc"
                          className="sm:col-span-2 rounded border border-slate-300 bg-white px-2 py-1.5"
                        />
                        <select
                          value={editTaskForm.category}
                          onChange={(e) => setEditTaskForm((p) => ({ ...p, category: e.target.value }))}
                          className="rounded border border-slate-300 bg-white px-2 py-1.5"
                          title="Chọn danh mục đã lưu"
                        >
                          {Array.from(
                            new Set([
                              ...savedCategories.map((c) => c.name),
                              ...DEFAULT_TASK_CATEGORIES,
                              ...tasks.map((x) => x.category || "Chung"),
                            ])
                          )
                            .sort((a, b) => a.localeCompare(b, "vi"))
                            .map((c) => (
                              <option key={c} value={c}>
                                {c}
                              </option>
                            ))}
                        </select>
                        <input
                          value={editTaskForm.newCategory}
                          onChange={(e) => setEditTaskForm((p) => ({ ...p, newCategory: e.target.value }))}
                          placeholder="Hoặc nhập danh mục mới..."
                          className="rounded border border-slate-300 bg-white px-2 py-1.5"
                        />
                        <input
                          value={editTaskForm.description}
                          onChange={(e) => setEditTaskForm((p) => ({ ...p, description: e.target.value }))}
                          placeholder="Mô tả ngắn"
                          className="sm:col-span-2 rounded border border-slate-300 bg-white px-2 py-1.5"
                        />
                        <div className="flex gap-1.5">
                          <input
                            type="number"
                            value={editTaskForm.durationMinutes}
                            onChange={(e) =>
                              setEditTaskForm((p) => ({ ...p, durationMinutes: Number(e.target.value) }))
                            }
                            title="Thời lượng (phút)"
                            className="w-1/2 rounded border border-slate-300 bg-white px-2 py-1.5"
                          />
                          <input
                            type="number"
                            value={editTaskForm.bufferMinutes}
                            onChange={(e) =>
                              setEditTaskForm((p) => ({ ...p, bufferMinutes: Number(e.target.value) }))
                            }
                            title="Đệm (phút)"
                            className="w-1/2 rounded border border-slate-300 bg-white px-2 py-1.5"
                          />
                        </div>
                        <div className="flex items-center gap-2">
                          <button
                            onClick={() => handleSaveTaskEdit(t.id)}
                            className="rounded-lg bg-indigo-600 px-3.5 py-1.5 font-semibold text-white"
                          >
                            Lưu
                          </button>
                          <button
                            onClick={() => setEditingTaskId(null)}
                            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-slate-600"
                          >
                            Hủy
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>

            {totalPages > 1 && (
              <div className="flex items-center justify-between border-t border-slate-100 pt-3 text-xs text-slate-600">
                <span>
                  Trang {safePage}/{totalPages} • Tổng {filteredTasks.length} đầu việc
                </span>
                <div className="flex gap-2">
                  <button
                    disabled={safePage <= 1}
                    onClick={() => setTaskPage((p) => Math.max(1, p - 1))}
                    className="rounded-lg border border-slate-300 px-3 py-1 disabled:opacity-40"
                  >
                    Trang trước
                  </button>
                  <button
                    disabled={safePage >= totalPages}
                    onClick={() => setTaskPage((p) => Math.min(totalPages, p + 1))}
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
      )}

      {tab === "zoom" && (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-amber-200 bg-amber-50 p-4">
            <div className="flex items-center gap-2 text-amber-900">
              <Settings2 className="h-5 w-5" />
              <div>
                <div className="text-sm font-bold">Tham số hệ thống: MAX_CONCURRENT_ZOOM</div>
                <div className="text-xs text-amber-800">
                  Tổng số phòng Zoom tối đa được phép chạy đồng thời trên tài khoản One Zoom.
                </div>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <input
                type="number"
                min={1}
                max={100}
                value={maxConcurrentZoom}
                onChange={(e) => setMaxConcurrentZoom(Number(e.target.value))}
                className="w-20 rounded-lg border border-amber-300 bg-white px-3 py-1.5 text-sm font-bold"
              />
              <button
                onClick={handleUpdateMaxZoom}
                className="rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-700"
              >
                Cập nhật trần
              </button>
            </div>
          </div>

          <div className="grid gap-6 lg:grid-cols-3">
            <form
              onSubmit={handleCreateZoom}
              className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-3"
            >
              <h2 className="font-bold text-slate-900">Thêm Link One Zoom Tĩnh</h2>
              <input
                required
                placeholder="Tên phòng (VD: One Zoom Room 03)"
                value={zoomLabel}
                onChange={(e) => setZoomLabel(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
              <input
                required
                placeholder="Meeting URL"
                value={zoomUrl}
                onChange={(e) => setZoomUrl(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
              <div className="grid grid-cols-2 gap-2">
                <input
                  required
                  placeholder="Meeting ID"
                  value={zoomId}
                  onChange={(e) => setZoomId(e.target.value)}
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
                <input
                  required
                  placeholder="Passcode"
                  value={zoomPasscode}
                  onChange={(e) => setZoomPasscode(e.target.value)}
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <input
                  required
                  type="password"
                  placeholder="Host Key (6 số)"
                  value={zoomHostKey}
                  onChange={(e) => setZoomHostKey(e.target.value)}
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
                <select
                  value={zoomTier}
                  onChange={(e) => setZoomTier(Number(e.target.value) as 100 | 300 | 500)}
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                >
                  <option value={100}>Sức chứa 100</option>
                  <option value={300}>Sức chứa 300</option>
                  <option value={500}>Sức chứa 500</option>
                </select>
              </div>
              <button className="w-full rounded-lg bg-indigo-600 py-2 text-sm font-semibold text-white hover:bg-indigo-700">
                Lưu &amp; Mã hóa Host Key
              </button>
            </form>

            {(() => {
              const q = zoomSearch.trim().toLowerCase();
              const filteredRooms = rooms.filter((r) => {
                if (zoomTierFilter && String(r.capacityTier) !== zoomTierFilter) return false;
                if (!q) return true;
                return r.label.toLowerCase().includes(q) || r.meetingId.toLowerCase().includes(q);
              });
              const perPage = 8;
              const totalPages = Math.max(1, Math.ceil(filteredRooms.length / perPage));
              const safePage = Math.min(zoomPage, totalPages);
              const pagedRooms = filteredRooms.slice((safePage - 1) * perPage, safePage * perPage);

              return (
            <div className="lg:col-span-2 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-bold text-slate-900">
                  Kho Link One Zoom ({filteredRooms.length}/{rooms.length})
                </h2>
                <div className="relative min-w-[180px] flex-1 max-w-xs">
                  <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-2" />
                  <input
                    value={zoomSearch}
                    onChange={(e) => {
                      setZoomSearch(e.target.value);
                      setZoomPage(1);
                    }}
                    placeholder="Tìm tên phòng, Meeting ID..."
                    className="w-full rounded-lg border border-slate-300 pl-8 pr-3 py-1 text-xs"
                  />
                </div>
              </div>
              <div className="flex flex-wrap gap-1.5 text-[11px]">
                {[
                  { id: "", label: "Tất cả" },
                  { id: "100", label: "Tier 100" },
                  { id: "300", label: "Tier 300" },
                  { id: "500", label: "Tier 500" },
                ].map((tier) => (
                  <button
                    key={tier.id}
                    type="button"
                    onClick={() => {
                      setZoomTierFilter(tier.id);
                      setZoomPage(1);
                    }}
                    className={`rounded-full px-2.5 py-0.5 font-semibold transition ${
                      zoomTierFilter === tier.id
                        ? "bg-indigo-600 text-white"
                        : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                    }`}
                  >
                    {tier.label}
                  </button>
                ))}
              </div>
              <div className="divide-y divide-slate-100">
                {pagedRooms.map((r) => (
                  <div key={r.id} className="py-3 text-sm space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="font-semibold text-slate-900">{r.label}</div>
                        <div className="text-xs text-slate-500">
                          ID: {r.meetingId} • Pass: {r.passcode} • Host Key: •••••• (AES-256-GCM)
                        </div>
                      </div>
                      <div className="flex items-center gap-2 text-xs">
                        <span className="rounded-full bg-emerald-50 px-2.5 py-1 font-semibold text-emerald-700">
                          Tier {r.capacityTier}
                        </span>
                        <button
                          onClick={() => {
                            setEditingZoomId(r.id);
                            setEditZoomForm({
                              label: r.label,
                              passcode: r.passcode,
                              capacityTier: r.capacityTier as 100 | 300 | 500,
                            });
                          }}
                          className="rounded-lg border border-slate-300 px-2 py-1 text-slate-700 hover:bg-slate-50 inline-flex items-center gap-1"
                        >
                          <Pencil className="h-3 w-3" /> Sửa
                        </button>
                        <button
                          onClick={() => handleDeleteZoom(r.id)}
                          className="rounded-lg border border-rose-200 px-2 py-1 text-rose-700 hover:bg-rose-50 inline-flex items-center gap-1"
                        >
                          <Trash2 className="h-3 w-3" /> Xóa
                        </button>
                      </div>
                    </div>
                    {editingZoomId === r.id && (
                      <div className="flex flex-wrap items-center gap-2 rounded-xl bg-slate-50 p-2.5 text-xs">
                        <input
                          value={editZoomForm.label}
                          onChange={(e) => setEditZoomForm((p) => ({ ...p, label: e.target.value }))}
                          className="flex-1 min-w-[160px] rounded border border-slate-300 bg-white px-2 py-1"
                        />
                        <input
                          value={editZoomForm.passcode}
                          onChange={(e) => setEditZoomForm((p) => ({ ...p, passcode: e.target.value }))}
                          className="w-24 rounded border border-slate-300 bg-white px-2 py-1"
                        />
                        <select
                          value={editZoomForm.capacityTier}
                          onChange={(e) =>
                            setEditZoomForm((p) => ({
                              ...p,
                              capacityTier: Number(e.target.value) as 100 | 300 | 500,
                            }))
                          }
                          className="rounded border border-slate-300 bg-white px-2 py-1"
                        >
                          <option value={100}>100</option>
                          <option value={300}>300</option>
                          <option value={500}>500</option>
                        </select>
                        <button
                          onClick={() => handleSaveZoomEdit(r.id)}
                          className="rounded bg-indigo-600 px-3 py-1 font-semibold text-white"
                        >
                          Lưu
                        </button>
                        <button
                          onClick={() => setEditingZoomId(null)}
                          className="rounded border border-slate-300 bg-white px-2.5 py-1 text-slate-600"
                        >
                          Hủy
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
              {totalPages > 1 && (
                <div className="flex items-center justify-between border-t border-slate-100 pt-3 text-xs text-slate-600">
                  <span>
                    Trang {safePage}/{totalPages} • Tổng {filteredRooms.length} phòng
                  </span>
                  <div className="flex gap-2">
                    <button
                      disabled={safePage <= 1}
                      onClick={() => setZoomPage((p) => Math.max(1, p - 1))}
                      className="rounded-lg border border-slate-300 px-3 py-1 disabled:opacity-40"
                    >
                      Trang trước
                    </button>
                    <button
                      disabled={safePage >= totalPages}
                      onClick={() => setZoomPage((p) => Math.min(totalPages, p + 1))}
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
        </div>
      )}

      {tab === "templates" && (
        <div className="grid gap-6 lg:grid-cols-3">
          <form
            onSubmit={handleCreateTemplate}
            className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-3"
          >
            <h2 className="font-bold text-slate-900 flex items-center gap-2 text-sm">
              <Plus className="h-4 w-4 text-indigo-600" />
              Tạo Program Template mới (FR-04)
            </h2>
            <input
              required
              placeholder="Tên gói (VD: Gói ELITE 6 Tháng)"
              value={tplName}
              onChange={(e) => setTplName(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            <div className="grid grid-cols-2 gap-2">
              <select
                value={tplTier}
                onChange={(e) => setTplTier(e.target.value as typeof tplTier)}
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
              >
                <option value="COMMUNITY">COMMUNITY</option>
                <option value="PRO">PRO</option>
                <option value="ELITE">ELITE</option>
                <option value="COACHING">COACHING</option>
                <option value="ONBOARDING">ONBOARDING</option>
              </select>
              <select
                value={tplDuration}
                onChange={(e) => setTplDuration(e.target.value as typeof tplDuration)}
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
              >
                <option value="W4">4 Tuần</option>
                <option value="W8">8 Tuần</option>
                <option value="M3">3 Tháng</option>
                <option value="M6">6 Tháng</option>
                <option value="M12">12 Tháng</option>
              </select>
            </div>
            <div className="grid grid-cols-3 gap-2 text-xs">
              <div>
                <label className="text-slate-600">Buổi/tuần</label>
                <input
                  type="number"
                  min={1}
                  max={7}
                  value={tplMaxPerWeek}
                  onChange={(e) => setTplMaxPerWeek(Number(e.target.value))}
                  className="mt-0.5 w-full rounded-lg border border-slate-300 px-2 py-1.5 text-sm"
                />
              </div>
              <div>
                <label className="text-slate-600">Cách (giờ)</label>
                <input
                  type="number"
                  min={0}
                  value={tplMinHours}
                  onChange={(e) => setTplMinHours(Number(e.target.value))}
                  className="mt-0.5 w-full rounded-lg border border-slate-300 px-2 py-1.5 text-sm"
                />
              </div>
              <div>
                <label className="text-slate-600">Đổi miễn phí</label>
                <input
                  type="number"
                  min={0}
                  value={tplFreeReschedule}
                  onChange={(e) => setTplFreeReschedule(Number(e.target.value))}
                  className="mt-0.5 w-full rounded-lg border border-slate-300 px-2 py-1.5 text-sm"
                />
              </div>
            </div>

            <div className="space-y-2 border-t border-slate-100 pt-2">
              <div className="flex items-center justify-between text-xs font-semibold text-slate-700">
                <span>Chuỗi buổi học ({tplSessions.length})</span>
                <button
                  type="button"
                  onClick={() =>
                    setTplSessions((p) => [
                      ...p,
                      {
                        title: `Buổi ${p.length + 1}: Coaching 1:1`,
                        sessionMode: "ONE_ON_ONE",
                        taskIds: tasks[0] ? [tasks[0].id] : [],
                        executionType: "SEQUENTIAL",
                      },
                    ])
                  }
                  className="text-indigo-600 hover:underline"
                >
                  + Thêm buổi
                </button>
              </div>
              {tplSessions.map((s, idx) => (
                <div key={idx} className="rounded-lg bg-slate-50 p-2 space-y-1.5 border border-slate-200">
                  <div className="flex items-center gap-1">
                    <input
                      required
                      value={s.title}
                      onChange={(e) =>
                        setTplSessions((prev) =>
                          prev.map((item, i) => (i === idx ? { ...item, title: e.target.value } : item))
                        )
                      }
                      className="flex-1 rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                    />
                    {tplSessions.length > 1 && (
                      <button
                        type="button"
                        onClick={() => setTplSessions((prev) => prev.filter((_, i) => i !== idx))}
                        className="text-rose-600 p-1"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    <select
                      value={s.sessionMode}
                      onChange={(e) =>
                        setTplSessions((prev) =>
                          prev.map((item, i) =>
                            i === idx
                              ? { ...item, sessionMode: e.target.value as "ONE_ON_ONE" | "GROUP_RECURRING" }
                              : item
                          )
                        )
                      }
                      className="rounded border border-slate-300 bg-white px-1.5 py-1 text-[11px]"
                    >
                      <option value="ONE_ON_ONE">1:1 Coaching</option>
                      <option value="GROUP_RECURRING">Group tuần</option>
                    </select>
                    <select
                      value={s.executionType}
                      onChange={(e) =>
                        setTplSessions((prev) =>
                          prev.map((item, i) =>
                            i === idx
                              ? { ...item, executionType: e.target.value as "SEQUENTIAL" | "PARALLEL" }
                              : item
                          )
                        )
                      }
                      className="rounded border border-slate-300 bg-white px-1.5 py-1 text-[11px]"
                    >
                      <option value="SEQUENTIAL">Nối tiếp (Sequential)</option>
                      <option value="PARALLEL">Song song (Parallel)</option>
                    </select>
                  </div>

                  {/* Chọn nhiều đầu việc cho mỗi buổi (có tìm kiếm & lọc danh mục) */}
                  <div className="space-y-1 pt-1">
                    <div className="flex items-center justify-between text-[11px] text-slate-600">
                      <span className="font-semibold">
                        Tổng thời lượng dự kiến:
                      </span>
                      <span className="font-semibold text-indigo-700">
                        {s.executionType === "SEQUENTIAL"
                          ? s.taskIds.reduce(
                              (sum, id) =>
                                sum + (tasks.find((t) => t.id === id)?.durationMinutes ?? 0),
                              0
                            )
                          : Math.max(
                              0,
                              ...s.taskIds.map(
                                (id) => tasks.find((t) => t.id === id)?.durationMinutes ?? 0
                              )
                            )}{" "}
                        phút
                      </span>
                    </div>
                    <SearchableCheckList
                      title="Đầu việc của buổi"
                      placeholder="Tìm đầu việc theo tên hoặc danh mục..."
                      options={tasks.map((t) => ({
                        id: t.id,
                        label: t.name,
                        category: t.category || "Chung",
                        subtitle: `${t.durationMinutes}p`,
                      }))}
                      selectedIds={s.taskIds}
                      showCategoryFilter
                      maxHeightClass="max-h-36"
                      onToggle={(tid) => toggleSessionTask(idx, tid)}
                    />
                  </div>
                </div>
              ))}
            </div>

            <button className="w-full rounded-lg bg-indigo-600 py-2 text-sm font-semibold text-white hover:bg-indigo-700">
              Lưu Program Template
            </button>
          </form>

          {(() => {
            const q = tplSearch.trim().toLowerCase();
            const filteredTpls = templates.filter((tpl) => {
              if (tplTierFilter && tpl.tier !== tplTierFilter) return false;
              if (!q) return true;
              return tpl.name.toLowerCase().includes(q) || tpl.tier.toLowerCase().includes(q);
            });
            const perPage = 6;
            const totalPages = Math.max(1, Math.ceil(filteredTpls.length / perPage));
            const safePage = Math.min(tplPage, totalPages);
            const pagedTpls = filteredTpls.slice((safePage - 1) * perPage, safePage * perPage);

            return (
          <div className="lg:col-span-2 space-y-4 content-start">
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-bold text-slate-900 text-sm">
                  Danh sách Program Templates ({filteredTpls.length}/{templates.length})
                </h2>
                <div className="relative min-w-[180px] flex-1 max-w-xs">
                  <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-2" />
                  <input
                    value={tplSearch}
                    onChange={(e) => {
                      setTplSearch(e.target.value);
                      setTplPage(1);
                    }}
                    placeholder="Tìm tên gói..."
                    className="w-full rounded-lg border border-slate-300 pl-8 pr-3 py-1 text-xs"
                  />
                </div>
              </div>
              <div className="flex flex-wrap gap-1.5 text-[11px]">
                {["", "COMMUNITY", "PRO", "ELITE", "COACHING", "ONBOARDING"].map((tier) => (
                  <button
                    key={tier}
                    type="button"
                    onClick={() => {
                      setTplTierFilter(tier);
                      setTplPage(1);
                    }}
                    className={`rounded-full px-2.5 py-0.5 font-semibold transition ${
                      tplTierFilter === tier
                        ? "bg-indigo-600 text-white"
                        : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                    }`}
                  >
                    {tier || "Tất cả"}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid gap-4 md:grid-cols-2">
            {pagedTpls.length === 0 ? (
              <div className="md:col-span-2 rounded-2xl border border-slate-200 bg-white p-6 text-sm text-slate-500">
                Không có Program Template nào khớp bộ lọc.
              </div>
            ) : (
              pagedTpls.map((tpl) => (
                <div key={tpl.id} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <h3 className="font-bold text-slate-900">{tpl.name}</h3>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <span className="rounded-full bg-indigo-50 px-2.5 py-1 text-xs font-bold text-indigo-700">
                        {tpl.tier} • {tpl.durationPreset}
                      </span>
                      <button
                        onClick={() => {
                          setEditingTplId(tpl.id);
                          setEditTplForm({
                            name: tpl.name,
                            tier: tpl.tier,
                            maxSessionsPerWeek: tpl.maxSessionsPerWeek,
                            freeRescheduleLimit: tpl.freeRescheduleLimit,
                          });
                        }}
                        className="rounded-lg border border-slate-300 p-1.5 text-slate-600 hover:bg-slate-50"
                        title="Sửa gói"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      <button
                        onClick={() => handleDeleteTpl(tpl.id)}
                        className="rounded-lg border border-rose-200 p-1.5 text-rose-600 hover:bg-rose-50"
                        title="Xóa gói"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                  {editingTplId === tpl.id && (
                    <div className="rounded-xl bg-slate-50 p-3 space-y-2 text-xs border border-slate-200">
                      <input
                        value={editTplForm.name}
                        onChange={(e) => setEditTplForm((p) => ({ ...p, name: e.target.value }))}
                        className="w-full rounded border border-slate-300 bg-white px-2 py-1"
                      />
                      <div className="flex flex-wrap gap-2">
                        <select
                          value={editTplForm.tier}
                          onChange={(e) => setEditTplForm((p) => ({ ...p, tier: e.target.value }))}
                          className="rounded border border-slate-300 bg-white px-2 py-1"
                        >
                          <option value="COMMUNITY">COMMUNITY</option>
                          <option value="PRO">PRO</option>
                          <option value="ELITE">ELITE</option>
                          <option value="COACHING">COACHING</option>
                          <option value="ONBOARDING">ONBOARDING</option>
                        </select>
                        <input
                          type="number"
                          value={editTplForm.maxSessionsPerWeek}
                          onChange={(e) =>
                            setEditTplForm((p) => ({ ...p, maxSessionsPerWeek: Number(e.target.value) }))
                          }
                          className="w-16 rounded border border-slate-300 bg-white px-2 py-1"
                          title="Buổi/tuần"
                        />
                        <button
                          onClick={() => handleSaveTplEdit(tpl.id)}
                          className="rounded bg-indigo-600 px-3 py-1 font-semibold text-white"
                        >
                          Lưu
                        </button>
                        <button
                          onClick={() => setEditingTplId(null)}
                          className="rounded border border-slate-300 bg-white px-2.5 py-1 text-slate-600"
                        >
                          Hủy
                        </button>
                      </div>
                    </div>
                  )}
                  <div className="mt-2 flex flex-wrap gap-2 text-xs text-slate-600">
                    <span>Tối đa {tpl.maxSessionsPerWeek} buổi/tuần</span>
                    <span>•</span>
                    <span>Cách {tpl.minHoursBetweenSessions}h</span>
                    <span>•</span>
                    <span>Miễn phí {tpl.freeRescheduleLimit} lượt đổi</span>
                  </div>
                  <ol className="mt-4 space-y-1.5 border-t border-slate-100 pt-3 text-xs">
                    {tpl.templateSessions.map((s) => (
                      <li key={s.id} className="flex items-center justify-between">
                        <span className="text-slate-700">
                          <strong>Buổi {s.sequenceOrder}:</strong> {s.title}
                        </span>
                        <span className="rounded bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">
                          {s.sessionMode}
                        </span>
                      </li>
                    ))}
                  </ol>
                </div>
              ))
            )}
            </div>
            {totalPages > 1 && (
              <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs text-slate-600">
                <span>
                  Trang {safePage}/{totalPages} • Tổng {filteredTpls.length} gói
                </span>
                <div className="flex gap-2">
                  <button
                    disabled={safePage <= 1}
                    onClick={() => setTplPage((p) => Math.max(1, p - 1))}
                    className="rounded-lg border border-slate-300 px-3 py-1 disabled:opacity-40"
                  >
                    Trang trước
                  </button>
                  <button
                    disabled={safePage >= totalPages}
                    onClick={() => setTplPage((p) => Math.min(totalPages, p + 1))}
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

      {tab === "events" && (
        <div className="grid gap-6 lg:grid-cols-3">
          <form
            onSubmit={handleCreateMasterEvent}
            className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-3"
          >
            <h2 className="font-bold text-slate-900 text-sm flex items-center gap-2">
              <CalendarDays className="h-4 w-4 text-indigo-600" />
              Tạo Sự Kiện Định Kỳ / Group Coaching
            </h2>
            <input
              required
              placeholder="Tên sự kiện (VD: Workshop PRO Tháng 12)"
              value={evtTitle}
              onChange={(e) => setEvtTitle(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            <select
              value={evtType}
              onChange={(e) => setEvtType(e.target.value as typeof evtType)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            >
              <option value="GROUP_RECURRING">Group Coaching định kỳ tuần</option>
              <option value="COHORT_EVENT">Sự kiện Cohort (tự động gán theo gói)</option>
            </select>
            <div className="grid grid-cols-1 gap-2">
              <input
                type="datetime-local"
                required
                value={evtStart}
                onChange={(e) => setEvtStart(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
              <input
                type="datetime-local"
                required
                value={evtEnd}
                onChange={(e) => setEvtEnd(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <select
                value={evtZoomId}
                onChange={(e) => setEvtZoomId(e.target.value)}
                className="rounded-lg border border-slate-300 px-2.5 py-2 text-xs"
              >
                <option value="">-- Chọn phòng One Zoom --</option>
                {rooms.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.label} ({r.capacityTier})
                  </option>
                ))}
              </select>
              <input
                type="number"
                min={1}
                max={500}
                value={evtCapacity}
                onChange={(e) => setEvtCapacity(Number(e.target.value))}
                placeholder="Sức chứa"
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div className="flex flex-wrap gap-3 text-xs pt-1">
              {["COMMUNITY", "PRO", "ELITE", "COACHING", "ONBOARDING"].map((tier) => (
                <label key={tier} className="flex items-center gap-1.5 font-medium text-slate-700">
                  <input
                    type="checkbox"
                    checked={evtTiers.includes(tier)}
                    onChange={() => toggleEvtTier(tier)}
                  />
                  {tier}
                </label>
              ))}
            </div>

            {/* Chọn nhiều đầu việc mặc định từ Kho đầu việc (có tìm kiếm & lọc danh mục) */}
            <div className="pt-1 border-t border-slate-100">
              <SearchableCheckList
                title="Đầu việc mặc định từ Kho việc"
                placeholder="Tìm đầu việc theo tên hoặc danh mục..."
                options={tasks.map((t) => ({
                  id: t.id,
                  label: t.name,
                  category: t.category || "Chung",
                  subtitle: `${t.durationMinutes}p`,
                }))}
                selectedIds={evtTaskIds}
                showCategoryFilter
                maxHeightClass="max-h-36"
                onToggle={(tid) =>
                  setEvtTaskIds((prev) =>
                    prev.includes(tid) ? prev.filter((id) => id !== tid) : [...prev, tid]
                  )
                }
              />
            </div>

            {/* Chọn Giảng viên phụ trách ca sẵn có (có tìm kiếm) */}
            <SearchableCheckList
              title="Giảng viên phụ trách"
              placeholder="Tìm tên Giảng viên / Staff..."
              options={staffOptions.map((st) => ({
                id: st.id,
                label: st.fullName,
              }))}
              selectedIds={evtTrainerIds}
              maxHeightClass="max-h-32"
              onToggle={(sid) =>
                setEvtTrainerIds((prev) =>
                  prev.includes(sid) ? prev.filter((id) => id !== sid) : [...prev, sid]
                )
              }
            />

            <button className="w-full rounded-lg bg-indigo-600 py-2 text-sm font-semibold text-white hover:bg-indigo-700">
              Lưu sự kiện
            </button>
          </form>

          {(() => {
            const q = evtSearch.trim().toLowerCase();
            const filteredEvents = events.filter((ev) => {
              if (evtTypeFilter && ev.eventType !== evtTypeFilter) return false;
              if (!q) return true;
              return (
                ev.title.toLowerCase().includes(q) ||
                (ev.zoom?.label ?? "").toLowerCase().includes(q) ||
                (ev.trainers ?? []).some((tr) => tr.fullName.toLowerCase().includes(q))
              );
            });
            const perPage = 8;
            const totalPages = Math.max(1, Math.ceil(filteredEvents.length / perPage));
            const safePage = Math.min(evtPage, totalPages);
            const pagedEvents = filteredEvents.slice((safePage - 1) * perPage, safePage * perPage);

            return (
          <div className="lg:col-span-2 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-bold text-slate-900">
                Danh sách Master Events ({filteredEvents.length}/{events.length})
              </h2>
              <div className="relative min-w-[180px] flex-1 max-w-xs">
                <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-2" />
                <input
                  value={evtSearch}
                  onChange={(e) => {
                    setEvtSearch(e.target.value);
                    setEvtPage(1);
                  }}
                  placeholder="Tìm sự kiện, giảng viên, phòng Zoom..."
                  className="w-full rounded-lg border border-slate-300 pl-8 pr-3 py-1 text-xs"
                />
              </div>
            </div>
            <div className="flex flex-wrap gap-1.5 text-[11px]">
              {[
                { id: "", label: "Tất cả" },
                { id: "GROUP_RECURRING", label: "Group hàng tuần" },
                { id: "COHORT_EVENT", label: "Sự kiện Cohort" },
              ].map((et) => (
                <button
                  key={et.id}
                  type="button"
                  onClick={() => {
                    setEvtTypeFilter(et.id);
                    setEvtPage(1);
                  }}
                  className={`rounded-full px-2.5 py-0.5 font-semibold transition ${
                    evtTypeFilter === et.id
                      ? "bg-indigo-600 text-white"
                      : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                  }`}
                >
                  {et.label}
                </button>
              ))}
            </div>
            <div className="divide-y divide-slate-100">
              {pagedEvents.map((ev) => (
                <div key={ev.id} className="py-3 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="font-semibold text-sm text-slate-900">{ev.title}</div>
                    <div className="text-xs text-slate-500">
                      {new Date(ev.startTimeUtc).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" })}{" "}
                      (GMT+7) • {ev.zoom?.label ?? "Chưa gán Zoom"}
                    </div>
                    {ev.tasks && ev.tasks.length > 0 && (
                      <div className="mt-1 flex flex-wrap gap-1">
                        {ev.tasks.map((t, i) => (
                          <span
                            key={t.id}
                            className="rounded bg-indigo-50 px-2 py-0.5 text-[10px] font-semibold text-indigo-700"
                          >
                            {i + 1}. {t.name} ({t.durationMinutes}p)
                          </span>
                        ))}
                      </div>
                    )}
                    {ev.trainers && ev.trainers.length > 0 && (
                      <div className="mt-1 text-[11px] text-slate-600">
                        GV: {ev.trainers.map((tr) => tr.fullName).join(", ")}
                      </div>
                    )}
                  </div>
                  <div className="flex flex-col items-end gap-2">
                    <div className="flex items-center gap-2 text-xs">
                      <span className="rounded-full bg-purple-50 px-2.5 py-0.5 font-semibold text-purple-700">
                        {ev.eventType}
                      </span>
                      <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-slate-700">
                        {ev._count?.bookedSessions ?? 0}/{ev.maxCapacity} chỗ
                      </span>
                      <button
                        onClick={() => {
                          setEditingEvtId(ev.id);
                          setEditEvtForm({ title: ev.title, maxCapacity: ev.maxCapacity });
                        }}
                        className="rounded-lg border border-slate-300 px-2 py-1 text-slate-700 hover:bg-slate-50 inline-flex items-center gap-1"
                      >
                        <Pencil className="h-3 w-3" /> Sửa
                      </button>
                      <button
                        onClick={() => handleDeleteEvt(ev.id)}
                        className="rounded-lg border border-rose-200 px-2 py-1 text-rose-700 hover:bg-rose-50 inline-flex items-center gap-1"
                      >
                        <Trash2 className="h-3 w-3" /> Xóa
                      </button>
                    </div>
                    {editingEvtId === ev.id && (
                      <div className="flex flex-wrap items-center gap-2 rounded-xl bg-slate-50 p-2 text-xs">
                        <input
                          value={editEvtForm.title}
                          onChange={(e) => setEditEvtForm((p) => ({ ...p, title: e.target.value }))}
                          className="rounded border border-slate-300 bg-white px-2 py-1"
                        />
                        <input
                          type="number"
                          value={editEvtForm.maxCapacity}
                          onChange={(e) =>
                            setEditEvtForm((p) => ({ ...p, maxCapacity: Number(e.target.value) }))
                          }
                          className="w-20 rounded border border-slate-300 bg-white px-2 py-1"
                        />
                        <button
                          onClick={() => handleSaveEvtEdit(ev.id)}
                          className="rounded bg-indigo-600 px-3 py-1 font-semibold text-white"
                        >
                          Lưu
                        </button>
                        <button
                          onClick={() => setEditingEvtId(null)}
                          className="rounded border border-slate-300 bg-white px-2 py-1 text-slate-600"
                        >
                          Hủy
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>
            {totalPages > 1 && (
              <div className="flex items-center justify-between border-t border-slate-100 pt-3 text-xs text-slate-600">
                <span>
                  Trang {safePage}/{totalPages} • Tổng {filteredEvents.length} sự kiện
                </span>
                <div className="flex gap-2">
                  <button
                    disabled={safePage <= 1}
                    onClick={() => setEvtPage((p) => Math.max(1, p - 1))}
                    className="rounded-lg border border-slate-300 px-3 py-1 disabled:opacity-40"
                  >
                    Trang trước
                  </button>
                  <button
                    disabled={safePage >= totalPages}
                    onClick={() => setEvtPage((p) => Math.min(totalPages, p + 1))}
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
