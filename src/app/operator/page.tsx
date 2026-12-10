"use client";

import { useEffect, useState } from "react";
import { UserPlus, Copy, CheckCircle2, ExternalLink, Pencil, Trash2 } from "lucide-react";
import Link from "next/link";

interface TemplateOption {
  id: string;
  name: string;
  tier: string;
  durationPreset: string;
}

interface EnrollmentRow {
  id: string;
  magicToken: string;
  magicLinkUrl: string;
  startDate: string;
  endDate: string;
  rescheduleUsedCount: number;
  paidRescheduleApproved: boolean;
  isInitialBooked: boolean;
  status: string;
  student: { fullName: string; email: string };
  template: { name: string; tier: string; freeRescheduleLimit: number };
}

export default function OperatorPage() {
  const [templates, setTemplates] = useState<TemplateOption[]>([]);
  const [enrollments, setEnrollments] = useState<EnrollmentRow[]>([]);
  const [studentEmail, setStudentEmail] = useState("");
  const [studentFullName, setStudentFullName] = useState("");
  const [templateId, setTemplateId] = useState("");
  const [startDate, setStartDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [message, setMessage] = useState("");
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [editingEnrId, setEditingEnrId] = useState<string | null>(null);
  const [editEnrForm, setEditEnrForm] = useState({ startDate: "", endDate: "", status: "PENDING_BOOKING" });

  async function handleSaveEnrEdit(id: string) {
    const res = await fetch(`/api/enrollments/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        startDateUtc: new Date(`${editEnrForm.startDate}T00:00:00.000Z`).toISOString(),
        endDateUtc: new Date(`${editEnrForm.endDate}T23:59:59.000Z`).toISOString(),
        status: editEnrForm.status,
      }),
    });
    if (res.ok) {
      setEditingEnrId(null);
      setMessage("Đã cập nhật hồ sơ ghi danh.");
      loadData();
    } else {
      const err = await res.json();
      setMessage(err.error ?? "Lỗi cập nhật hồ sơ ghi danh");
    }
  }

  async function handleDeleteEnr(enr: EnrollmentRow) {
    if (!confirm(`Xóa hồ sơ ghi danh của học viên "${enr.student.fullName}"?`)) return;
    const res = await fetch(`/api/enrollments/${enr.id}`, { method: "DELETE" });
    if (res.ok) {
      setMessage("Đã xóa hồ sơ ghi danh.");
      loadData();
    } else {
      const err = await res.json();
      setMessage(err.error ?? "Không thể xóa hồ sơ ghi danh");
    }
  }

  async function loadData() {
    try {
      const [tplRes, enrRes] = await Promise.all([
        fetch("/api/templates").then((r) => r.json()),
        fetch("/api/enrollments").then((r) => r.json()),
      ]);
      if (tplRes.templates) {
        setTemplates(tplRes.templates);
        if (!templateId && tplRes.templates[0]) setTemplateId(tplRes.templates[0].id);
      }
      if (enrRes.enrollments) setEnrollments(enrRes.enrollments);
    } catch {
      setMessage("Chưa kết nối cơ sở dữ liệu.");
    }
  }

  useEffect(() => {
    loadData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function handleCreateEnrollment(e: React.FormEvent) {
    e.preventDefault();
    setMessage("");
    const res = await fetch("/api/enrollments", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        studentEmail,
        studentFullName,
        templateId,
        startDateUtc: new Date(`${startDate}T00:00:00.000Z`).toISOString(),
      }),
    });
    const data = await res.json();
    if (res.ok) {
      setStudentEmail("");
      setStudentFullName("");
      setMessage(
        `Đã kích hoạt hồ sơ & sinh Magic Link thành công! Tự động gán ${data.autoEnrolledCohortEvents?.length ?? 0} sự kiện Cohort.`
      );
      loadData();
    } else {
      setMessage(data.error ?? "Lỗi kích hoạt hồ sơ");
    }
  }

  async function handleApproveFee(id: string) {
    const res = await fetch(`/api/enrollments/${id}/approve-fee`, { method: "POST" });
    if (res.ok) {
      setMessage("Đã xác nhận thu phí dời lịch cho học viên (FR-10).");
      loadData();
    }
  }

  function copyLink(id: string, url: string) {
    navigator.clipboard.writeText(url);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Cổng Tư Vấn / CSKH (Operator)</h1>
        <p className="text-sm text-slate-500">
          FR-05: Kích hoạt hồ sơ, tự tính End_Date, Clone N buổi, tự động gán Cohort Events &amp; gửi Magic Link.
        </p>
      </div>

      {message && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          {message}
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-3">
        <form
          onSubmit={handleCreateEnrollment}
          className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-4"
        >
          <h2 className="font-bold text-slate-900 flex items-center gap-2">
            <UserPlus className="h-4 w-4 text-emerald-600" />
            Kích hoạt Hồ sơ Khách hàng
          </h2>
          <div>
            <label className="block text-xs font-medium text-slate-700">Họ tên học viên</label>
            <input
              required
              value={studentFullName}
              onChange={(e) => setStudentFullName(e.target.value)}
              placeholder="Nguyễn Văn A"
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700">Email Google của khách</label>
            <input
              required
              type="email"
              value={studentEmail}
              onChange={(e) => setStudentEmail(e.target.value)}
              placeholder="khachhang@gmail.com"
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700">Chọn Program Template</label>
            <select
              required
              value={templateId}
              onChange={(e) => setTemplateId(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            >
              {templates.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name} ({t.tier} - {t.durationPreset})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700">Ngày bắt đầu (Start_Date)</label>
            <input
              type="date"
              required
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <button className="w-full rounded-lg bg-emerald-600 py-2 text-sm font-semibold text-white hover:bg-emerald-700">
            Tạo hồ sơ &amp; Sinh Magic Link
          </button>
        </form>

        <div className="lg:col-span-2 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="font-bold text-slate-900 mb-3">Danh sách Hồ sơ Ghi danh ({enrollments.length})</h2>
          <div className="space-y-3">
            {enrollments.length === 0 ? (
              <p className="py-6 text-sm text-slate-500">Chưa có hồ sơ ghi danh nào.</p>
            ) : (
              enrollments.map((enr) => (
                <div
                  key={enr.id}
                  className="rounded-xl border border-slate-200 p-4 flex flex-wrap items-center justify-between gap-3"
                >
                  <div>
                    <div className="font-semibold text-sm text-slate-900">
                      {enr.student.fullName}{" "}
                      <span className="text-xs font-normal text-slate-500">({enr.student.email})</span>
                    </div>
                    <div className="text-xs text-slate-600 mt-0.5">
                      {enr.template.name} • Hạn gói: {enr.startDate.slice(0, 10)} → {enr.endDate.slice(0, 10)}
                    </div>
                    <div className="mt-1.5 flex items-center gap-2 text-xs">
                      <span
                        className={`rounded-full px-2 py-0.5 font-semibold ${
                          enr.isInitialBooked
                            ? "bg-emerald-50 text-emerald-700"
                            : "bg-amber-50 text-amber-700"
                        }`}
                      >
                        {enr.isInitialBooked ? "Đã đặt đủ N buổi" : "Chờ đặt lịch ban đầu"}
                      </span>
                      <span className="rounded-full bg-slate-100 px-2 py-0.5 text-slate-700">
                        Đổi lịch: {enr.rescheduleUsedCount}/{enr.template.freeRescheduleLimit}
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-col items-end gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        onClick={() => copyLink(enr.id, enr.magicLinkUrl)}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                      >
                        {copiedId === enr.id ? (
                          <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                        ) : (
                          <Copy className="h-3.5 w-3.5" />
                        )}
                        Copy Magic Link
                      </button>
                      <Link
                        href={`/book/${enr.magicToken}`}
                        target="_blank"
                        className="inline-flex items-center gap-1 rounded-lg bg-indigo-50 px-2.5 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-100"
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                        Mở trang đặt lịch
                      </Link>
                      {enr.rescheduleUsedCount >= enr.template.freeRescheduleLimit &&
                        !enr.paidRescheduleApproved && (
                          <button
                            onClick={() => handleApproveFee(enr.id)}
                            className="rounded-lg bg-amber-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-amber-700"
                          >
                            Duyệt đã thu phí
                          </button>
                        )}
                      <button
                        onClick={() => {
                          setEditingEnrId(enr.id);
                          setEditEnrForm({
                            startDate: enr.startDate.slice(0, 10),
                            endDate: enr.endDate.slice(0, 10),
                            status: enr.status,
                          });
                        }}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                      >
                        <Pencil className="h-3 w-3" /> Sửa
                      </button>
                      <button
                        onClick={() => handleDeleteEnr(enr)}
                        className="inline-flex items-center gap-1 rounded-lg border border-rose-200 px-2.5 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-50"
                      >
                        <Trash2 className="h-3 w-3" /> Xóa
                      </button>
                    </div>
                    {editingEnrId === enr.id && (
                      <div className="flex flex-wrap items-center gap-2 rounded-xl bg-slate-50 p-2 text-xs">
                        <input
                          type="date"
                          value={editEnrForm.startDate}
                          onChange={(e) => setEditEnrForm((p) => ({ ...p, startDate: e.target.value }))}
                          className="rounded border border-slate-300 bg-white px-2 py-1"
                        />
                        <span>→</span>
                        <input
                          type="date"
                          value={editEnrForm.endDate}
                          onChange={(e) => setEditEnrForm((p) => ({ ...p, endDate: e.target.value }))}
                          className="rounded border border-slate-300 bg-white px-2 py-1"
                        />
                        <select
                          value={editEnrForm.status}
                          onChange={(e) => setEditEnrForm((p) => ({ ...p, status: e.target.value }))}
                          className="rounded border border-slate-300 bg-white px-2 py-1"
                        >
                          <option value="PENDING_BOOKING">PENDING_BOOKING</option>
                          <option value="ACTIVE">ACTIVE</option>
                          <option value="COMPLETED">COMPLETED</option>
                          <option value="CANCELLED">CANCELLED</option>
                        </select>
                        <button
                          onClick={() => handleSaveEnrEdit(enr.id)}
                          className="rounded bg-indigo-600 px-3 py-1 font-semibold text-white"
                        >
                          Lưu
                        </button>
                        <button
                          onClick={() => setEditingEnrId(null)}
                          className="rounded border border-slate-300 bg-white px-2 py-1 text-slate-600"
                        >
                          Hủy
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
