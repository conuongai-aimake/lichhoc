"use client";

import { useEffect, useState } from "react";
import {
  UserPlus,
  Copy,
  CheckCircle2,
  ExternalLink,
  Pencil,
  Trash2,
  Mail,
  KeyRound,
  Lock,
  Unlock,
} from "lucide-react";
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
  student: {
    id: string;
    fullName: string;
    email: string;
    phoneZalo?: string;
    bookingLocked?: boolean;
    feeBalanceVnd?: number;
  };
  template: { name: string; tier: string; freeRescheduleLimit: number };
}

export default function OperatorPage() {
  const [templates, setTemplates] = useState<TemplateOption[]>([]);
  const [enrollments, setEnrollments] = useState<EnrollmentRow[]>([]);
  const [studentEmail, setStudentEmail] = useState("");
  const [studentFullName, setStudentFullName] = useState("");
  const [studentPhoneZalo, setStudentPhoneZalo] = useState("");
  const [templateId, setTemplateId] = useState("");
  const [startDate, setStartDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [message, setMessage] = useState("");
  const [gmailFallbackUrl, setGmailFallbackUrl] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [editingEnrId, setEditingEnrId] = useState<string | null>(null);
  const [editEnrForm, setEditEnrForm] = useState({
    startDate: "",
    endDate: "",
    status: "PENDING_BOOKING",
    phoneZalo: "",
    feeBalanceVnd: 0,
  });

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
    setGmailFallbackUrl(null);
    const res = await fetch("/api/enrollments", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        studentEmail,
        studentFullName,
        studentPhoneZalo,
        templateId,
        startDateUtc: new Date(`${startDate}T00:00:00.000Z`).toISOString(),
      }),
    });
    const data = await res.json();
    if (res.ok) {
      setStudentEmail("");
      setStudentFullName("");
      setStudentPhoneZalo("");
      const sentOk = data.emailResult?.sent;
      if (!sentOk && data.emailResult?.gmailComposeUrl) {
        setGmailFallbackUrl(data.emailResult.gmailComposeUrl);
      }
      setMessage(
        sentOk
          ? `Đã kích hoạt hồ sơ & GỬI EMAIL Magic Link tự động tới ${data.enrollment.student.email}!`
          : `Đã kích hoạt hồ sơ & sinh Magic Link thành công! (Chưa gắn RESEND_API_KEY — bấm nút "Gửi ngay qua Gmail" bên dưới để gửi Magic Link tới email học viên).`
      );
      loadData();
    } else {
      setMessage(data.error ?? "Lỗi kích hoạt hồ sơ");
    }
  }

  async function handleResendEmail(enr: EnrollmentRow) {
    setGmailFallbackUrl(null);
    const res = await fetch(`/api/enrollments/${enr.id}/resend-magic-link`, { method: "POST" });
    const data = await res.json();
    if (res.ok) {
      if (data.emailResult?.sent) {
        setMessage(`Đã gửi lại email Magic Link tự động tới ${enr.student.email}!`);
      } else if (data.emailResult?.gmailComposeUrl) {
        window.open(data.emailResult.gmailComposeUrl, "_blank", "noopener,noreferrer");
        setMessage(`Đã mở sẵn thư Gmail chứa Magic Link gửi tới ${enr.student.email}.`);
      }
    } else {
      setMessage(data.error ?? "Không thể gửi email Magic Link");
    }
  }

  async function handleRegenerateMagicLink(enr: EnrollmentRow) {
    if (!confirm(`Cấp lại Magic Link mới cho "${enr.student.fullName}"? (Link cũ sẽ hết hiệu lực)`)) return;
    const res = await fetch(`/api/users/${enr.student.id}/regenerate-magic-link`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ enrollmentId: enr.id }),
    });
    const data = await res.json();
    if (res.ok) {
      navigator.clipboard?.writeText(data.magicLinkUrl);
      if (!data.emailResult?.sent && data.emailResult?.gmailComposeUrl) {
        setGmailFallbackUrl(data.emailResult.gmailComposeUrl);
      }
      setMessage(
        data.emailResult?.sent
          ? `Đã cấp lại Magic Link mới & gửi email tới ${enr.student.email}!`
          : `Đã cấp lại Magic Link mới (đã copy vào clipboard). Bấm "Gửi ngay qua Gmail" để gửi email cho học viên.`
      );
      loadData();
    } else {
      setMessage(data.error ?? "Không thể cấp lại Magic Link");
    }
  }

  async function handleToggleBookingLock(enr: EnrollmentRow) {
    const nextLocked = !enr.student.bookingLocked;
    const res = await fetch(`/api/users/${enr.student.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ bookingLocked: nextLocked }),
    });
    if (res.ok) {
      setMessage(
        nextLocked
          ? `Đã khóa quyền đặt lịch của ${enr.student.fullName}.`
          : `Đã mở lại quyền đặt lịch cho ${enr.student.fullName}.`
      );
      loadData();
    }
  }

  async function handleApproveFee(id: string) {
    const res = await fetch(`/api/enrollments/${id}/approve-fee`, { method: "POST" });
    if (res.ok) {
      setMessage("Đã xác nhận thu phí dời lịch cho học viên (FR-10).");
      loadData();
    }
  }

  async function handleSaveEnrEdit(enr: EnrollmentRow) {
    const [enrRes, stuRes] = await Promise.all([
      fetch(`/api/enrollments/${enr.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          startDateUtc: new Date(`${editEnrForm.startDate}T00:00:00.000Z`).toISOString(),
          endDateUtc: new Date(`${editEnrForm.endDate}T23:59:59.000Z`).toISOString(),
          status: editEnrForm.status,
        }),
      }),
      fetch(`/api/users/${enr.student.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          phoneZalo: editEnrForm.phoneZalo,
          feeBalanceVnd: Number(editEnrForm.feeBalanceVnd),
        }),
      }),
    ]);

    if (enrRes.ok && stuRes.ok) {
      setEditingEnrId(null);
      setMessage("Đã cập nhật hồ sơ Học viên & Ghi danh.");
      loadData();
    } else {
      setMessage("Lỗi cập nhật hồ sơ ghi danh.");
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

  function copyLink(id: string, url: string) {
    navigator.clipboard.writeText(url);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">
          Cổng Tư Vấn / CSKH — Quản Lý Học Viên &amp; Ghi Danh (Duy Nhất)
        </h1>
        <p className="text-sm text-slate-500">
          Cổng tập trung duy nhất quản lý Học viên, kích hoạt gói, sinh &amp; gửi email Magic Link, khóa quyền đặt lịch và duyệt phí dời lịch.
        </p>
      </div>

      {message && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900 flex flex-wrap items-center justify-between gap-2">
          <span>{message}</span>
          {gmailFallbackUrl && (
            <a
              href={gmailFallbackUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-800"
            >
              <Mail className="h-3.5 w-3.5" />
              Gửi ngay qua Gmail
            </a>
          )}
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-3">
        <form
          onSubmit={handleCreateEnrollment}
          className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-3.5"
        >
          <h2 className="font-bold text-slate-900 flex items-center gap-2">
            <UserPlus className="h-4 w-4 text-emerald-600" />
            Kích hoạt Học viên &amp; Ghi danh mới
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
            <label className="block text-xs font-medium text-slate-700">Email Google (nhận Magic Link)</label>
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
            <label className="block text-xs font-medium text-slate-700">SĐT / Zalo nhận nhắc lịch</label>
            <input
              value={studentPhoneZalo}
              onChange={(e) => setStudentPhoneZalo(e.target.value)}
              placeholder="0909xxxxxx"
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
          <button className="w-full rounded-lg bg-emerald-600 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700">
            Tạo hồ sơ &amp; Gửi Email Magic Link
          </button>
        </form>

        <div className="lg:col-span-2 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="font-bold text-slate-900 mb-3">
            Danh sách Học viên &amp; Hồ sơ Ghi danh ({enrollments.length})
          </h2>
          <div className="space-y-3">
            {enrollments.length === 0 ? (
              <p className="py-6 text-sm text-slate-500">Chưa có hồ sơ ghi danh nào.</p>
            ) : (
              enrollments.map((enr) => (
                <div
                  key={enr.id}
                  className="rounded-xl border border-slate-200 p-4 space-y-3"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2 font-semibold text-sm text-slate-900">
                        <span>{enr.student.fullName}</span>
                        <span className="text-xs font-normal text-slate-500">
                          ({enr.student.email})
                        </span>
                        {enr.student.bookingLocked && (
                          <span className="rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-bold text-rose-700">
                            Đã khóa đặt lịch
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-slate-600 mt-0.5">
                        {enr.template.name} • Hạn gói: {enr.startDate.slice(0, 10)} →{" "}
                        {enr.endDate.slice(0, 10)}
                        {enr.student.phoneZalo ? ` • Zalo/SĐT: ${enr.student.phoneZalo}` : ""}
                      </div>
                      <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs">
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
                        {(enr.student.feeBalanceVnd ?? 0) > 0 && (
                          <span className="rounded-full bg-rose-50 px-2 py-0.5 font-semibold text-rose-700">
                            Công nợ: {(enr.student.feeBalanceVnd ?? 0).toLocaleString("vi-VN")} VND
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        onClick={() => handleResendEmail(enr)}
                        className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
                        title="Gửi email chứa Magic Link cho học viên"
                      >
                        <Mail className="h-3.5 w-3.5" />
                        Gửi Email Magic Link
                      </button>
                      <button
                        onClick={() => copyLink(enr.id, enr.magicLinkUrl)}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                      >
                        {copiedId === enr.id ? (
                          <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                        ) : (
                          <Copy className="h-3.5 w-3.5" />
                        )}
                        Copy Link
                      </button>
                      <Link
                        href={`/book/${enr.magicToken}`}
                        target="_blank"
                        className="inline-flex items-center gap-1 rounded-lg bg-indigo-50 px-2.5 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-100"
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                        Mở link
                      </Link>
                      <button
                        onClick={() => handleRegenerateMagicLink(enr)}
                        className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-50"
                      >
                        <KeyRound className="h-3 w-3" />
                        Cấp lại link
                      </button>
                      <button
                        onClick={() => handleToggleBookingLock(enr)}
                        className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold ${
                          enr.student.bookingLocked
                            ? "bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
                            : "bg-amber-50 text-amber-800 hover:bg-amber-100"
                        }`}
                      >
                        {enr.student.bookingLocked ? (
                          <Unlock className="h-3 w-3" />
                        ) : (
                          <Lock className="h-3 w-3" />
                        )}
                        {enr.student.bookingLocked ? "Mở khóa" : "Khóa đặt"}
                      </button>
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
                            phoneZalo: enr.student.phoneZalo ?? "",
                            feeBalanceVnd: enr.student.feeBalanceVnd ?? 0,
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
                  </div>

                  {editingEnrId === enr.id && (
                    <div className="flex flex-wrap items-center gap-2 rounded-xl bg-slate-50 p-2.5 text-xs border border-slate-200">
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
                      <input
                        value={editEnrForm.phoneZalo}
                        onChange={(e) => setEditEnrForm((p) => ({ ...p, phoneZalo: e.target.value }))}
                        placeholder="SĐT/Zalo"
                        className="w-28 rounded border border-slate-300 bg-white px-2 py-1"
                      />
                      <input
                        type="number"
                        value={editEnrForm.feeBalanceVnd}
                        onChange={(e) =>
                          setEditEnrForm((p) => ({ ...p, feeBalanceVnd: Number(e.target.value) }))
                        }
                        placeholder="Công nợ VND"
                        className="w-28 rounded border border-slate-300 bg-white px-2 py-1"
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
                        onClick={() => handleSaveEnrEdit(enr)}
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
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
