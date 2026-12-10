# Kiến Trúc Hệ Thống (ARCHITECTURE.md)

## 1. Tổng quan phân tầng
Hệ thống tuân thủ nguyên tắc tách biệt rõ ràng giữa **Edge Security (`src/middleware.ts`)**, **Scheduling Engine thuần logic (`src/engine/`)**, **Tầng hạ tầng (`src/lib/`, `src/config/`)**, **Tầng API (`src/app/api/`)** và **Tầng Giao diện (`src/app/`, `src/components/`)**:

```text
[Next.js Frontend UI (Login, Admin, Operator [Học viên], Trainer, Student Magic Link, Reports GMT+7)]
                       │
                       ▼
[Edge Middleware (src/middleware.ts) — HMAC-SHA256 HttpOnly Session + Multi-Role RBAC]
                       │
                       ▼
[REST API Routes (src/app/api/*) — Zod Validation + Bounded Pagination (max 200)]
        │                                     │
        ▼                                     ▼
[Scheduling Engine (src/engine/*)]     [Infrastructure (src/lib/* + src/config/env.ts)]
 - health-rule.ts (5h / 1.5h)           - db.ts (Prisma + @prisma/adapter-d1 / SQLite local)
 - zero-gap-scoring.ts (+100/-80/+30)   - lock.ts (Redis Distributed Lock + 15p Cart Lock)
 - zoom-allocator.ts (Bin-Packing)      - crypto.ts (AES-256-GCM cho host_key & token)
 - batch-validator.ts (FR-07)           - google-calendar.ts (2-way Idempotent Sync + Dedup)
 - domino-reschedule.ts (FR-08..10)     - email.ts (Magic Link Email: Resend / Webhook / Gmail)
 - overtime.ts (Overlap Alert)          - session.ts (Multi-Role HMAC-SHA256 Session)
                       │
                       ▼
[Cloudflare D1 (`lichhoc-db-prod`, UTC ISO-8601) + Freedom Shared Google Calendar]
```

## 2. Xác thực & Phân quyền Đa vai trò (RBAC)
- **Người chưa đăng nhập**: Bị chặn tuyệt đối tại Edge Middleware (`401` cho API nội bộ, redirect `/login` cho trang nội bộ).
- **Đăng nhập Google OAuth (`/api/auth/login` → `/api/auth/google-calendar/callback`)**:
  - Nhân sự nội bộ (`ADMIN`, `OPERATOR`, `STAFF` — hỗ trợ đa vai trò qua cột `roles[]`, ví dụ `["ADMIN", "STAFF"]`) được cấp cookie `hco_session` (`HttpOnly`, `Secure`, `SameSite=Lax`).
  - Học viên đã ghi danh đăng nhập Google tại `/login` được tự động chuyển thẳng sang `/book/<magicToken>` của chính mình (cô lập tuyệt đối, ẩn menu nội bộ).
- **Nguồn quản lý Học viên duy nhất**: Cổng CSKH (`/operator`).

## 3. Luồng Concurrency Control trên Cloudflare D1
- Kiểm tra xung đột nhân sự, sự kiện đa phân hệ (`staff_schedule_events`) và phòng Zoom (±10p) dưới **Distributed Lock** (`acquireDistributedLock`, giải phóng trong `finally`).
- Ghi nguyên tử bằng **D1 Batch Transaction `prisma.$transaction([...])`** (không dùng interactive transaction callback theo giới hạn của D1).
- Đồng bộ 2 chiều Google Calendar (**Freedom – Lịch chung**) thực hiện idempotent bằng `deterministicId` (`PUT` cập nhật / `POST` tạo mới) + kéo sự kiện ngoài vào `staff_schedule_events` để khóa khung giờ booking.
