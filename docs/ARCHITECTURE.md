# Kiến Trúc Hệ Thống (ARCHITECTURE.md)

## 1. Tổng quan phân tầng
Hệ thống tuân thủ nguyên tắc tách biệt rõ ràng giữa **Scheduling Engine thuần logic**, **Tầng hạ tầng (`src/lib/`, `src/config/`)**, **Tầng API (`src/app/api/`)** và **Tầng Giao diện (`src/app/`, `src/components/`)**:

```text
[Next.js Frontend UI (4 Portals + Reports GMT+7)]
                       │
                       ▼
[REST API Routes (src/app/api/*) — Zod Validation + Pagination]
        │                                     │
        ▼                                     ▼
[Scheduling Engine (src/engine/*)]     [Infrastructure (src/lib/* + src/config/env.ts)]
 - health-rule.ts (5h / 1.5h)           - db.ts (Prisma + @prisma/adapter-neon)
 - zero-gap-scoring.ts (+100/-80/+30)   - lock.ts (Redis Distributed Lock + 15p Cart Lock)
 - zoom-allocator.ts (Bin-Packing)      - crypto.ts (AES-256-GCM cho host_key & token)
 - batch-validator.ts (FR-07)           - google-calendar.ts (2-way Calendar API v3)
 - domino-reschedule.ts (FR-08..10)     - timezone.ts (UTC core ↔ GMT+7 reports)
                       │
                       ▼
[Neon PostgreSQL (UTC Timestamptz) + Upstash Redis]
```

## 2. Luồng Concurrency Control khi chốt lịch trọn gói
1. Học viên chọn đủ $N$ buổi → mỗi lần chọn khóa tạm 15 phút (`POST /api/booking/cart-lock`).
2. Khi nhấn **Xác nhận toàn bộ lịch** (`POST /api/booking/confirm`):
   - Validate toàn bộ ràng buộc gói (`validateUpfrontBatchBooking`).
   - Chiếm Distributed Lock (`acquireDistributedLock`), giải phóng bắt buộc trong `finally`.
   - Chạy PostgreSQL `Serializable` transaction kiểm tra xung đột: (a) `session_task_assignments` của nhân sự, (b) `staff_schedule_events` có `blocksBooking = true`, (c) `zoom_pool` đệm `±10` phút.
   - Đồng bộ Google Calendar tách biệt cho Học viên & Giảng viên sau khi transaction commit (không gọi API ngoài bên trong transaction DB).

## 3. Phân tách 3 môi trường triển khai
- `dev` → Worker `lichhoc-dev` + Neon branch `dev`
- `test` → Worker `lichhoc-test` + Neon branch `test`
- `main` → Worker `lichhoc` (Production: `https://lichhoc.conuongai.workers.dev`) + Neon branch `production`
