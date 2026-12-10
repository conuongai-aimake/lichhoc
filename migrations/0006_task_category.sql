-- Migration 0006: Bổ sung cột phân loại danh mục (category) cho Kho đầu việc (task_library)
ALTER TABLE "task_library" ADD COLUMN "category" TEXT NOT NULL DEFAULT 'Chung';

CREATE INDEX IF NOT EXISTS "task_library_category_idx" ON "task_library" ("category");
