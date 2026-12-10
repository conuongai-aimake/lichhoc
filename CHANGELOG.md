# Changelog

## [Unreleased]
### Added
- Áp dụng bộ quy tắc chuẩn hóa `AGENTS.md` cho toàn dự án (`project_mode: PRODUCTION`).
- Tạo nguồn đọc & kiểm tra biến môi trường duy nhất tại `src/config/env.ts` (chặn thiếu `ENCRYPTION_KEY` ở production) kèm bộ test `src/config/env.test.ts`.
- Chuẩn hóa phân trang (`limit`/`offset`, trần 200) và format lỗi có mã lỗi qua `src/lib/api-error.ts` cho các API danh sách.
- Bổ sung tài liệu kiến trúc `docs/ARCHITECTURE.md`, thuật ngữ `docs/GLOSSARY.md` và quyết định kiến trúc `docs/adr/0001-neon-driver-adapter-cloudflare.md`.
- Tích hợp phân hệ lịch sự kiện & công việc đa phân hệ của nhân sự (`staff_schedule_events`) chặn booking và tính quy tắc 5h/1.5h.
- Triển khai production live trên Cloudflare Workers (`https://lichhoc.conuongai.workers.dev`) kết nối Neon PostgreSQL qua `@prisma/adapter-neon`.
