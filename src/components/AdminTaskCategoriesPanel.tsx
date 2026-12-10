"use client";

import { useCallback, useEffect, useState } from "react";
import { FolderKanban, Plus, Pencil, Trash2, Search } from "lucide-react";

export interface TaskCategoryItem {
  id: string;
  name: string;
  description: string;
  taskCount: number;
}

export function AdminTaskCategoriesPanel({ onChanged }: { onChanged?: () => void }) {
  const [categories, setCategories] = useState<TaskCategoryItem[]>([]);
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const perPage = 10;

  const [newName, setNewName] = useState("");
  const [newDesc, setNewDesc] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState("");
  const [editDesc, setEditDesc] = useState("");
  const [notice, setNotice] = useState("");

  const loadCategories = useCallback(async () => {
    const res = await fetch("/api/task-categories?limit=200");
    const data = await res.json();
    if (res.ok && data.categories) {
      setCategories(data.categories);
    }
  }, []);

  useEffect(() => {
    void loadCategories();
  }, [loadCategories]);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setNotice("");
    const res = await fetch("/api/task-categories", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: newName.trim(), description: newDesc.trim() }),
    });
    const data = await res.json();
    if (res.ok) {
      setNewName("");
      setNewDesc("");
      setNotice(`✅ Đã thêm danh mục "${data.category.name}".`);
      await loadCategories();
      onChanged?.();
    } else {
      setNotice(`❌ ${data.error ?? "Không thể thêm danh mục."}`);
    }
  }

  async function handleSaveEdit(id: string) {
    setNotice("");
    const res = await fetch(`/api/task-categories/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: editName.trim(), description: editDesc.trim() }),
    });
    const data = await res.json();
    if (res.ok) {
      setEditingId(null);
      setNotice("✅ Đã cập nhật danh mục & tự động đồng bộ toàn bộ đầu việc liên quan.");
      await loadCategories();
      onChanged?.();
    } else {
      setNotice(`❌ ${data.error ?? "Không thể cập nhật danh mục."}`);
    }
  }

  async function handleDelete(cat: TaskCategoryItem) {
    if (cat.name === "Chung") return;
    const ok = window.confirm(
      `Xóa danh mục "${cat.name}"? (${cat.taskCount} đầu việc hiện thuộc danh mục này sẽ được chuyển về danh mục "Chung".)`
    );
    if (!ok) return;
    setNotice("");
    const res = await fetch(`/api/task-categories/${cat.id}`, { method: "DELETE" });
    const data = await res.json();
    if (res.ok) {
      setNotice(`🗑️ Đã xóa danh mục "${cat.name}".`);
      await loadCategories();
      onChanged?.();
    } else {
      setNotice(`❌ ${data.error ?? "Không thể xóa danh mục."}`);
    }
  }

  const q = search.trim().toLowerCase();
  const filtered = categories.filter(
    (c) =>
      !q ||
      c.name.toLowerCase().includes(q) ||
      (c.description ?? "").toLowerCase().includes(q)
  );
  const totalPages = Math.max(1, Math.ceil(filtered.length / perPage));
  const safePage = Math.min(page, totalPages);
  const paged = filtered.slice((safePage - 1) * perPage, safePage * perPage);

  return (
    <div className="grid gap-6 lg:grid-cols-3">
      <form
        onSubmit={handleCreate}
        className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-4 self-start"
      >
        <h2 className="font-bold text-slate-900 flex items-center gap-2">
          <Plus className="h-4 w-4 text-indigo-600" />
          Thêm Danh mục Đầu việc
        </h2>
        <div>
          <label className="block text-xs font-medium text-slate-700">Tên danh mục</label>
          <input
            required
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder="VD: Triển khai AI, Tư vấn Chiến lược..."
            className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-700">Mô tả ngắn</label>
          <input
            value={newDesc}
            onChange={(e) => setNewDesc(e.target.value)}
            placeholder="Mô tả nhóm công việc (tùy chọn)"
            className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
        </div>
        <button className="w-full rounded-lg bg-indigo-600 py-2 text-sm font-semibold text-white hover:bg-indigo-700">
          Lưu danh mục
        </button>
      </form>

      <div className="lg:col-span-2 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-bold text-slate-900 flex items-center gap-2">
            <FolderKanban className="h-4 w-4 text-indigo-600" />
            Quản lý Danh mục Đầu việc ({filtered.length}/{categories.length})
          </h2>
          <div className="relative min-w-[200px] flex-1 max-w-xs">
            <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-2" />
            <input
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Tìm tên danh mục..."
              className="w-full rounded-lg border border-slate-300 pl-8 pr-3 py-1 text-xs"
            />
          </div>
        </div>

        {notice && (
          <div className="rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-2 text-xs text-indigo-900">
            {notice}
          </div>
        )}

        <div className="divide-y divide-slate-100">
          {paged.length === 0 ? (
            <p className="py-6 text-center text-xs text-slate-500">Không có danh mục nào khớp tìm kiếm.</p>
          ) : (
            paged.map((cat) => (
              <div key={cat.id} className="py-3 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-sm text-slate-900">{cat.name}</span>
                      <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-[11px] font-semibold text-indigo-700">
                        {cat.taskCount} đầu việc
                      </span>
                    </div>
                    <div className="text-xs text-slate-500">
                      {cat.description || "Không có mô tả"}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 text-xs">
                    <button
                      onClick={() => {
                        setEditingId(cat.id);
                        setEditName(cat.name);
                        setEditDesc(cat.description ?? "");
                      }}
                      className="rounded-lg border border-slate-300 px-2.5 py-1 text-slate-700 hover:bg-slate-50 inline-flex items-center gap-1"
                    >
                      <Pencil className="h-3 w-3" /> Sửa
                    </button>
                    {cat.name !== "Chung" && (
                      <button
                        onClick={() => void handleDelete(cat)}
                        className="rounded-lg border border-rose-200 px-2.5 py-1 text-rose-700 hover:bg-rose-50 inline-flex items-center gap-1"
                      >
                        <Trash2 className="h-3 w-3" /> Xóa
                      </button>
                    )}
                  </div>
                </div>

                {editingId === cat.id && (
                  <div className="grid gap-2 sm:grid-cols-3 rounded-xl bg-slate-50 p-3 text-xs border border-indigo-200">
                    <input
                      value={editName}
                      onChange={(e) => setEditName(e.target.value)}
                      placeholder="Tên danh mục"
                      className="rounded border border-slate-300 bg-white px-2.5 py-1.5"
                    />
                    <input
                      value={editDesc}
                      onChange={(e) => setEditDesc(e.target.value)}
                      placeholder="Mô tả"
                      className="rounded border border-slate-300 bg-white px-2.5 py-1.5"
                    />
                    <div className="flex items-center gap-2">
                      <button
                        onClick={() => void handleSaveEdit(cat.id)}
                        className="rounded-lg bg-indigo-600 px-3 py-1.5 font-semibold text-white"
                      >
                        Lưu &amp; Đồng bộ
                      </button>
                      <button
                        onClick={() => setEditingId(null)}
                        className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-slate-600"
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
              Trang {safePage}/{totalPages} • Tổng {filtered.length} danh mục
            </span>
            <div className="flex gap-2">
              <button
                disabled={safePage <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="rounded-lg border border-slate-300 px-3 py-1 disabled:opacity-40"
              >
                Trang trước
              </button>
              <button
                disabled={safePage >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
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
