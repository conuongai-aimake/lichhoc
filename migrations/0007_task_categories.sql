-- Migration 0007: Bảng quản lý danh mục đầu việc (task_categories)
CREATE TABLE IF NOT EXISTS "task_categories" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "name" TEXT NOT NULL UNIQUE,
  "description" TEXT NOT NULL DEFAULT '',
  "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- Nạp sẵn các danh mục chuẩn ban đầu
INSERT OR IGNORE INTO "task_categories" ("id", "name", "description") VALUES
  ('cat_onboarding', 'Onboarding', 'Cài đặt hệ thống, đánh giá đầu vào & thiết lập ban đầu'),
  ('cat_coaching_11', 'Coaching 1:1', 'Các buổi đồng hành, kèm cặp và review KPI 1:1'),
  ('cat_technical', 'Kỹ thuật / Cài đặt', 'Cấu hình công cụ, máy trạm, kỹ thuật chuyên sâu'),
  ('cat_group_ws', 'Group Workshop', 'Phòng thực hành, hỏi đáp kỹ thuật & sự kiện nhóm'),
  ('cat_operations', 'Vận hành', 'Các đầu việc vận hành & hỗ trợ nội bộ'),
  ('cat_general', 'Chung', 'Danh mục mặc định cho các đầu việc khác');

-- Đồng bộ mọi danh mục hiện có trong task_library vào task_categories
INSERT OR IGNORE INTO "task_categories" ("id", "name", "description")
SELECT 'cat_auto_' || lower(hex(randomblob(4))), DISTINCT_CAT.category, ''
FROM (SELECT DISTINCT "category" FROM "task_library" WHERE "category" IS NOT NULL AND trim("category") != '') AS DISTINCT_CAT;
