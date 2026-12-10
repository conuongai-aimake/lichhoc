"use client";

import { useEffect, useState } from "react";
import { Download, Clock, Users, GraduationCap, AlertCircle } from "lucide-react";

type ReportType = "staff-hours" | "student-progress" | "reschedule-gaps";

export default function ReportsPage() {
  const [type, setType] = useState<ReportType>("staff-hours");
  const [rows, setRows] = useState<Array<Record<string, unknown>>>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    setLoading(true);
    fetch(`/api/reports?type=${type}`)
      .then((r) => r.json())
      .then((data) => setRows(data.rows ?? []))
      .catch(() => setRows([]))
      .finally(() => setLoading(false));
  }, [type]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Báo Cáo Quản Trị Tập Trung</h1>
          <p className="text-sm text-slate-500 flex items-center gap-1.5 mt-0.5">
            <Clock className="h-4 w-4 text-indigo-600" />
            Múi giờ cố định: <strong>Asia/Ho_Chi_Minh (GMT+7)</strong> — Mục 3.6 SRS
          </p>
        </div>

        <a
          href={`/api/reports?type=${type}&format=csv`}
          className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white shadow-sm hover:bg-indigo-700"
        >
          <Download className="h-4 w-4" />
          Xuất CSV / Excel (GMT+7)
        </a>
      </div>

      <div className="flex flex-wrap gap-2">
        {[
          { id: "staff-hours", label: "FR-14: Giờ làm việc Nhân sự", icon: Users },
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
    </div>
  );
}
