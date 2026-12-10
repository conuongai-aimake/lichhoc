"use client";

import { useMemo, useState } from "react";
import { Search } from "lucide-react";

export interface SearchableOption {
  id: string;
  label: string;
  category?: string;
  subtitle?: string;
}

interface SearchableCheckListProps {
  title: string;
  placeholder?: string;
  options: SearchableOption[];
  selectedIds: string[];
  onToggle: (id: string) => void;
  showCategoryFilter?: boolean;
  maxHeightClass?: string;
}

/**
 * Bộ chọn nhiều có ô tìm kiếm và lọc nhanh theo danh mục (dùng cho Đầu việc, Giảng viên ở mọi form Admin).
 */
export function SearchableCheckList({
  title,
  placeholder = "Tìm kiếm...",
  options,
  selectedIds,
  onToggle,
  showCategoryFilter = false,
  maxHeightClass = "max-h-44",
}: SearchableCheckListProps) {
  const [query, setQuery] = useState("");
  const [activeCat, setActiveCat] = useState("");

  const categories = useMemo(() => {
    if (!showCategoryFilter) return [];
    const set = new Set<string>();
    for (const o of options) {
      if (o.category) set.add(o.category);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, "vi"));
  }, [options, showCategoryFilter]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return options.filter((o) => {
      if (activeCat && o.category !== activeCat) return false;
      if (!q) return true;
      return (
        o.label.toLowerCase().includes(q) ||
        (o.category ?? "").toLowerCase().includes(q) ||
        (o.subtitle ?? "").toLowerCase().includes(q)
      );
    });
  }, [options, query, activeCat]);

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between text-xs">
        <span className="font-semibold text-slate-700">{title}</span>
        <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-[11px] font-semibold text-indigo-700">
          Đã chọn: {selectedIds.length}
        </span>
      </div>

      <div className="relative">
        <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-2" />
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={placeholder}
          className="w-full rounded-lg border border-slate-300 bg-white pl-8 pr-2.5 py-1.5 text-xs"
        />
      </div>

      {showCategoryFilter && categories.length > 0 && (
        <div className="flex flex-wrap gap-1">
          <button
            type="button"
            onClick={() => setActiveCat("")}
            className={`rounded-full px-2 py-0.5 text-[10px] font-semibold transition ${
              activeCat === ""
                ? "bg-indigo-600 text-white"
                : "bg-slate-100 text-slate-600 hover:bg-slate-200"
            }`}
          >
            Tất cả
          </button>
          {categories.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setActiveCat(cat === activeCat ? "" : cat)}
              className={`rounded-full px-2 py-0.5 text-[10px] font-semibold transition ${
                activeCat === cat
                  ? "bg-indigo-600 text-white"
                  : "bg-slate-100 text-slate-600 hover:bg-slate-200"
              }`}
            >
              {cat}
            </button>
          ))}
        </div>
      )}

      <div
        className={`${maxHeightClass} overflow-y-auto rounded-lg border border-slate-200 bg-white p-2 space-y-1`}
      >
        {filtered.length === 0 ? (
          <p className="py-2 text-center text-[11px] text-slate-400">Không có mục nào khớp tìm kiếm.</p>
        ) : (
          filtered.map((opt) => {
            const checked = selectedIds.includes(opt.id);
            return (
              <label
                key={opt.id}
                className={`flex items-start gap-2 rounded-md px-1.5 py-1 text-xs cursor-pointer transition ${
                  checked ? "bg-indigo-50/70" : "hover:bg-slate-50"
                }`}
              >
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={() => onToggle(opt.id)}
                  className="mt-0.5 shrink-0"
                />
                <div className="min-w-0 flex-1">
                  <div className="font-medium text-slate-800 leading-snug">{opt.label}</div>
                  {(opt.category || opt.subtitle) && (
                    <div className="flex flex-wrap items-center gap-1.5 mt-0.5 text-[10px] text-slate-500">
                      {opt.category && (
                        <span className="rounded bg-slate-100 px-1.5 py-0.5 font-semibold text-slate-600">
                          {opt.category}
                        </span>
                      )}
                      {opt.subtitle && <span>{opt.subtitle}</span>}
                    </div>
                  )}
                </div>
              </label>
            );
          })
        )}
      </div>
    </div>
  );
}
