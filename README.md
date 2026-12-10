# Hybrid Coaching & Training Orchestrator (SRS v1.0)

Hệ thống Điều phối Chương trình Đồng hành & Đặt lịch Đào tạo Lai xây dựng bằng **Next.js (App Router + TypeScript)**, **PostgreSQL (Prisma)**, **Redis (`ioredis`)** và **Tailwind CSS**.

## 1. Cấu trúc cốt lõi
- `prisma/schema.prisma`: 11 bảng CSDL cốt lõi theo SRS v1.0 (`users`, `task_library`, `staff_profiles`, `zoom_pool`, `program_templates`, `template_sessions`, `master_events`, `enrollments`, `booked_sessions`, `session_task_assignments`, `reschedule_logs`) + `system_settings`. Toàn bộ timestamp lưu chuẩn UTC (`Timestamptz`).
- `src/engine/`: Scheduling Engine độc lập gồm:
  - `health-rule.ts`: Quy tắc sức khỏe nhân sự 5h / 1.5h (Work Streaks)
  - `zero-gap-scoring.ts`: Chấm điểm khớp liền lịch (`+100` / `-80` / `+0..+30`)
  - `zoom-allocator.ts`: Cấp phát kho link One Zoom Bin-Packing + `MAX_CONCURRENT_ZOOM` + đệm `±10` phút
  - `batch-validator.ts`: Ràng buộc Đặt trọn gói ngay từ đầu (Buổi 1..N, mật độ/tuần, `End_Date`)
  - `domino-reschedule.ts`: Chặn dời lịch `< 24h`, Dời dây chuyền Domino (Cách 1), hạn mức 2 lượt miễn phí & thu phí
- `src/lib/`: Mã hóa AES-256-GCM (`crypto.ts`), Distributed Lock & 15p Cart Lock (`lock.ts`), Google Calendar 2 chiều (`google-calendar.ts`), Nhắc lịch đa tầng (`notifications.ts`), Quy đổi GMT+7 & xuất CSV (`timezone.ts`).

## 2. Hướng dẫn chạy Local
```bash
# 1. Tạo file biến môi trường
copy .env.example .env

# 2. Khởi chạy PostgreSQL & Redis (nếu dùng Docker) hoặc điền DATABASE_URL cloud (Neon/Supabase)
docker compose up -d

# 3. Cài dependencies, đẩy schema & tạo dữ liệu mẫu
pnpm install
pnpm db:generate
pnpm db:push
pnpm db:seed

# 4. Chạy Unit Tests cho Scheduling Engine & Crypto
pnpm test

# 5. Chạy ứng dụng
pnpm dev
```
