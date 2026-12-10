"use client";

import { useCallback, useEffect, useState } from "react";
import { BellRing, CheckCircle2, AlertTriangle, Play, RefreshCw, Clock, Send } from "lucide-react";

interface ReminderLogRow {
  id: string;
  bookedSessionId: string;
  reminderType: "SESSION_30M_BEFORE" | "PENDING_CONFIRMATION_2H";
  channel: "EMAIL" | "TELEGRAM" | "ZALO_ZNS" | "WEBHOOK";
  recipient: string;
  windowKey: string;
  status: "SENT" | "FAILED" | "SKIPPED";
  errorMessage: string | null;
  sentAtUtc: string;
  bookedSession?: {
    id: string;
    title: string;
    startTimeUtc: string | null;
    endTimeUtc: string | null;
    attendanceStatus: string;
  } | null;
}

interface ChannelsStatus {
  email: { configured: boolean; provider: string };
  telegram: { configured: boolean; provider: string };
  zaloZns: { configured: boolean; provider: string };
  cronSecretConfigured: boolean;
}

interface ReminderStats {
  overduePendingCount: number;
  upcoming2hCount: number;
  sent7dCount: number;
  failed7dCount: number;
}

function formatGmt7Client(iso: string | null | undefined): string {
  if (!iso) return "—";
  try {
    return new Intl.DateTimeFormat("vi-VN", {
      timeZone: "Asia/Ho_Chi_Minh",
      hour: "2-digit",
      minute: "2-digit",
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

export function AdminRemindersPanel() {
  const [logs, setLogs] = useState<ReminderLogRow[]>([]);
  const [total, setTotal] = useState(0);
  const [offset, setOffset] = useState(0);
  const limit = 25;

  const [typeFilter, setTypeFilter] = useState<string>("");
  const [statusFilter, setStatusFilter] = useState<string>("");
  const [channels, setChannels] = useState<ChannelsStatus | null>(null);
  const [stats, setStats] = useState<ReminderStats | null>(null);
  const [loading, setLoading] = useState(false);
  const [runningSweep, setRunningSweep] = useState(false);
  const [sweepBanner, setSweepBanner] = useState<string>("");

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({
        limit: String(limit),
        offset: String(offset),
      });
      if (typeFilter) qs.set("type", typeFilter);
      if (statusFilter) qs.set("status", statusFilter);

      const res = await fetch(`/api/reminders?${qs.toString()}`);
      const data = await res.json();
      if (res.ok) {
        setLogs(data.logs ?? []);
        setTotal(data.pagination?.total ?? 0);
        setChannels(data.channels ?? null);
        setStats(data.stats ?? null);
      } else {
        setSweepBanner(`⚠️ Không tải được nhật ký nhắc lịch: ${data.error ?? res.status}`);
      }
    } finally {
      setLoading(false);
    }
  }, [offset, typeFilter, statusFilter]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  async function handleRunSweepNow() {
    setRunningSweep(true);
    setSweepBanner("");
    try {
      const res = await fetch("/api/cron/reminders", { method: "POST" });
      const data = await res.json();
      if (!res.ok) {
        setSweepBanner(`❌ Lỗi chạy quét nhắc lịch: ${data.error ?? res.status}`);
        return;
      }
      const s = data.summary;
      setSweepBanner(
        `✅ Đã quét xong lúc ${formatGmt7Client(s.ranAtUtc)} (GMT+7): chuyển ${s.transitionedToPendingConfirmation} buổi sang Chờ xác nhận • ${s.due30mCount} buổi sắp diễn ra (30p) • ${s.overdue2hCount} buổi quá hạn 2h • Đã gửi: ${s.sentCount} | Lỗi: ${s.failedCount} | Bỏ qua (chưa cấu hình kênh): ${s.skippedCount}.`
      );
      await loadData();
    } finally {
      setRunningSweep(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* Thẻ KPI tổng quan */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
            <span>Sắp diễn ra (2 giờ tới)</span>
            <Clock className="h-4 w-4 text-indigo-500" />
          </div>
          <div className="mt-2 text-2xl font-bold text-slate-900">
            {stats?.upcoming2hCount ?? 0}
          </div>
          <div className="mt-1 text-xs text-slate-500">Sẽ tự động nhắc trước 30 phút (FR-12)</div>
        </div>

        <div className="rounded-2xl border border-amber-200 bg-amber-50/60 p-4 shadow-sm">
          <div className="flex items-center justify-between text-xs font-semibold text-amber-800">
            <span>Quá hạn xác nhận (&ge; 2 giờ)</span>
            <AlertTriangle className="h-4 w-4 text-amber-600" />
          </div>
          <div className="mt-2 text-2xl font-bold text-amber-900">
            {stats?.overduePendingCount ?? 0}
          </div>
          <div className="mt-1 text-xs text-amber-700">Nhắc định kỳ Giảng viên mỗi 2 giờ</div>
        </div>

        <div className="rounded-2xl border border-emerald-200 bg-emerald-50/50 p-4 shadow-sm">
          <div className="flex items-center justify-between text-xs font-semibold text-emerald-800">
            <span>Đã gửi thành công (7 ngày)</span>
            <Send className="h-4 w-4 text-emerald-600" />
          </div>
          <div className="mt-2 text-2xl font-bold text-emerald-900">
            {stats?.sent7dCount ?? 0}
          </div>
          <div className="mt-1 text-xs text-emerald-700">Không trùng lặp theo cửa sổ thời gian</div>
        </div>

        <div className="rounded-2xl border border-rose-200 bg-rose-50/50 p-4 shadow-sm">
          <div className="flex items-center justify-between text-xs font-semibold text-rose-800">
            <span>Gửi thất bại (7 ngày)</span>
            <BellRing className="h-4 w-4 text-rose-600" />
          </div>
          <div className="mt-2 text-2xl font-bold text-rose-900">
            {stats?.failed7dCount ?? 0}
          </div>
          <div className="mt-1 text-xs text-rose-700">Tự động thử lại ở lần quét tiếp theo</div>
        </div>
      </div>

      {/* Trạng thái kênh & Nút chạy quét thủ công */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-bold text-slate-900 flex items-center gap-2">
              <BellRing className="h-4 w-4 text-indigo-600" />
              Kênh nhắc nhở đa tầng (FR-12) &amp; Quét quá hạn xác nhận 2h
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Endpoint cron tự động: <code className="rounded bg-slate-100 px-1.5 py-0.5">POST /api/cron/reminders</code> (header{" "}
              <code className="rounded bg-slate-100 px-1.5 py-0.5">Authorization: Bearer &lt;CRON_SECRET&gt;</code>, chu kỳ khuyến nghị mỗi 5–10 phút).
            </p>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={() => void loadData()}
              disabled={loading}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
              Làm mới
            </button>
            <button
              onClick={() => void handleRunSweepNow()}
              disabled={runningSweep}
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              <Play className="h-3.5 w-3.5" />
              {runningSweep ? "Đang quét & gửi..." : "Quét & Gửi Nhắc Lịch Ngay"}
            </button>
          </div>
        </div>

        {channels && (
          <div className="flex flex-wrap gap-2 text-xs">
            <span
              className={`inline-flex items-center gap-1 rounded-full px-3 py-1 font-semibold ${
                channels.email.configured
                  ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                  : "bg-slate-100 text-slate-600"
              }`}
            >
              <CheckCircle2 className="h-3.5 w-3.5" />
              Email: {channels.email.configured ? channels.email.provider : "Chưa cấu hình"}
            </span>
            <span
              className={`inline-flex items-center gap-1 rounded-full px-3 py-1 font-semibold ${
                channels.telegram.configured
                  ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                  : "bg-slate-100 text-slate-600"
              }`}
            >
              <CheckCircle2 className="h-3.5 w-3.5" />
              Telegram: {channels.telegram.configured ? channels.telegram.provider : "Chưa cấu hình"}
            </span>
            <span
              className={`inline-flex items-center gap-1 rounded-full px-3 py-1 font-semibold ${
                channels.zaloZns.configured
                  ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                  : "bg-slate-100 text-slate-600"
              }`}
            >
              <CheckCircle2 className="h-3.5 w-3.5" />
              Zalo ZNS: {channels.zaloZns.configured ? "WEBHOOK" : "Chưa cấu hình"}
            </span>
            <span
              className={`inline-flex items-center gap-1 rounded-full px-3 py-1 font-semibold ${
                channels.cronSecretConfigured
                  ? "bg-indigo-50 text-indigo-700 border border-indigo-200"
                  : "bg-amber-50 text-amber-800 border border-amber-200"
              }`}
            >
              CRON_SECRET: {channels.cronSecretConfigured ? "Đã bảo vệ" : "Chưa cài (chỉ chạy tay Admin)"}
            </span>
          </div>
        )}

        {sweepBanner && (
          <div className="rounded-xl border border-indigo-200 bg-indigo-50 px-4 py-3 text-xs text-indigo-900">
            {sweepBanner}
          </div>
        )}
      </div>

      {/* Bảng nhật ký gửi nhắc lịch (GMT+7) */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="font-bold text-slate-900">Nhật ký gửi nhắc lịch ({total})</h3>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <select
              value={typeFilter}
              onChange={(e) => {
                setOffset(0);
                setTypeFilter(e.target.value);
              }}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
            >
              <option value="">Tất cả loại nhắc</option>
              <option value="SESSION_30M_BEFORE">Nhắc trước 30 phút (FR-12)</option>
              <option value="PENDING_CONFIRMATION_2H">Nhắc xác nhận quá 2 giờ</option>
            </select>
            <select
              value={statusFilter}
              onChange={(e) => {
                setOffset(0);
                setStatusFilter(e.target.value);
              }}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
            >
              <option value="">Tất cả trạng thái</option>
              <option value="SENT">Đã gửi (SENT)</option>
              <option value="FAILED">Lỗi (FAILED)</option>
              <option value="SKIPPED">Bỏ qua (SKIPPED)</option>
            </select>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-slate-500">
                <th className="py-2 pr-3 font-semibold">Thời gian (GMT+7)</th>
                <th className="py-2 pr-3 font-semibold">Loại nhắc</th>
                <th className="py-2 pr-3 font-semibold">Buổi học</th>
                <th className="py-2 pr-3 font-semibold">Kênh</th>
                <th className="py-2 pr-3 font-semibold">Người nhận</th>
                <th className="py-2 pr-3 font-semibold">Trạng thái</th>
                <th className="py-2 font-semibold">Ghi chú</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {logs.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-6 text-center text-slate-500">
                    Chưa có nhật ký nhắc lịch nào. Nhấn &ldquo;Quét &amp; Gửi Nhắc Lịch Ngay&rdquo; hoặc cấu hình Cron tự động.
                  </td>
                </tr>
              ) : (
                logs.map((row) => (
                  <tr key={row.id} className="hover:bg-slate-50/70">
                    <td className="py-2.5 pr-3 whitespace-nowrap text-slate-700">
                      {formatGmt7Client(row.sentAtUtc)}
                    </td>
                    <td className="py-2.5 pr-3 whitespace-nowrap">
                      {row.reminderType === "SESSION_30M_BEFORE" ? (
                        <span className="rounded-full bg-indigo-50 px-2 py-0.5 font-semibold text-indigo-700">
                          Trước 30 phút
                        </span>
                      ) : (
                        <span className="rounded-full bg-amber-50 px-2 py-0.5 font-semibold text-amber-800">
                          Quá hạn 2h ({row.windowKey})
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 pr-3 text-slate-900 font-medium">
                      {row.bookedSession?.title ?? row.bookedSessionId}
                    </td>
                    <td className="py-2.5 pr-3 font-semibold text-slate-700">{row.channel}</td>
                    <td className="py-2.5 pr-3 text-slate-600">{row.recipient}</td>
                    <td className="py-2.5 pr-3">
                      <span
                        className={`rounded-full px-2 py-0.5 font-semibold ${
                          row.status === "SENT"
                            ? "bg-emerald-50 text-emerald-700"
                            : row.status === "FAILED"
                              ? "bg-rose-50 text-rose-700"
                              : "bg-slate-100 text-slate-600"
                        }`}
                      >
                        {row.status}
                      </span>
                    </td>
                    <td className="py-2.5 text-slate-500 max-w-xs truncate" title={row.errorMessage ?? ""}>
                      {row.errorMessage ?? "OK"}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {total > limit && (
          <div className="flex items-center justify-between pt-2 text-xs text-slate-600">
            <span>
              Hiển thị {offset + 1}–{Math.min(offset + limit, total)} / {total}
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
