"use client";

import { useEffect, useState } from "react";
import { CalendarCheck2, ExternalLink, RefreshCw } from "lucide-react";

interface SharedCalendarStatus {
  calendarId: string;
  calendarName: string;
  mode: "SERVICE_ACCOUNT" | "OAUTH_REFRESH_TOKEN" | "MOCK_PENDING_CREDENTIALS";
  isLiveConfigured: boolean;
  openCalendarUrl: string;
}

export function SharedCalendarBanner() {
  const [status, setStatus] = useState<SharedCalendarStatus | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [syncResult, setSyncResult] = useState("");

  useEffect(() => {
    fetch("/api/integrations/shared-calendar")
      .then((r) => r.json())
      .then((d) => {
        if (d.sharedCalendar) setStatus(d.sharedCalendar);
      })
      .catch((err) => console.warn("[SHARED_CAL_STATUS_ERR]", err));
  }, []);

  async function handleBulkSync() {
    setSyncing(true);
    setSyncResult("");
    try {
      const res = await fetch("/api/integrations/shared-calendar", { method: "POST" });
      const data = await res.json();
      if (res.ok) {
        setSyncResult(
          data.syncedLiveCount > 0 || data.pulledExternalEventsCount > 0 || data.duplicatesRemoved > 0
            ? `Đồng bộ 2 chiều xong: Đẩy ${data.syncedLiveCount}/${data.totalProcessed} việc lên Lịch chung • Kéo ${data.pulledExternalEventsCount ?? 0} lịch bận ngoài về khóa booking • Dọn ${data.duplicatesRemoved ?? 0} bản trùng!`
            : data.lastError
            ? `Lỗi đồng bộ Google Calendar: ${data.lastError}`
            : `Đã chuẩn bị ${data.totalProcessed} sự kiện (chờ gắn Google Credentials trên Cloudflare).`
        );
      }
    } finally {
      setSyncing(false);
    }
  }

  if (!status) return null;

  return (
    <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-4 flex flex-wrap items-center justify-between gap-3">
      <div className="space-y-1">
        <div className="flex flex-wrap items-center gap-2 text-sm font-bold text-emerald-950">
          <CalendarCheck2 className="h-4 w-4 text-emerald-700" />
          <span>Tích hợp Lịch chung: {status.calendarName}</span>
          <span
            className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
              status.isLiveConfigured
                ? "bg-emerald-600 text-white"
                : "bg-amber-100 text-amber-800"
            }`}
          >
            {status.isLiveConfigured ? `LIVE (${status.mode})` : "CHỜ GẮN GOOGLE CREDENTIALS"}
          </span>
        </div>
        <div className="text-xs text-emerald-900/80">
          Mọi buổi Coaching, công việc phân hệ khác, Sự kiện định kỳ &amp; Cảnh báo Overtime tự động đồng bộ kèm nhắc lịch 30p/10p cho toàn bộ Staff đã tham gia.
        </div>
        {syncResult && <div className="text-xs font-semibold text-indigo-800">{syncResult}</div>}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <button
          disabled={syncing}
          onClick={handleBulkSync}
          className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-700 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-60"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${syncing ? "animate-spin" : ""}`} />
          {syncing ? "Đang đồng bộ 2 chiều..." : "Đồng bộ 2 chiều & Dọn trùng"}
        </button>
        <a
          href={status.openCalendarUrl}
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-1 rounded-xl border border-emerald-300 bg-white px-3 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-50"
        >
          <ExternalLink className="h-3.5 w-3.5" />
          Mở Google Calendar
        </a>
      </div>
    </div>
  );
}
