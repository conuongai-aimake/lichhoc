# Changelog

## [Unreleased]
### Changed
- **Siết bảo mật Cổng Giảng viên (`/trainer`) & đồng bộ xóa lịch học viên với Magic Link**:
  - Chỉ `ADMIN` mới được xem/chọn tất cả nhân sự tại `/trainer` và các API `/api/staff`, `/api/trainer/schedule`, `/api/staff/events`; tài khoản `STAFF` không có quyền `ADMIN` chỉ thấy duy nhất lịch, Host Key và sự kiện của chính mình (`403` nếu gọi sang nhân sự khác).
  - `DELETE /api/booked-sessions/[id]` chặn tuyệt đối việc xóa buổi học đã tham gia/điểm danh (`COMPLETED` / `NO_SHOW`); khi xóa buổi chưa tham gia, đưa buổi về trạng thái chưa chọn khung giờ (`startTimeUtc = null`), đặt lại `enrollment.isInitialBooked = false` và tự phục hồi buổi thiếu trên `/api/booking/magic/[magicToken]` (`Cache-Control: no-store`) để Magic Link cập nhật ngay lập tức.
- **Siết quy tắc định mức buổi/tuần ngay lúc quét lịch & Tự động chuyển buổi + Hiển thị đủ giờ bắt đầu–kết thúc**: `/api/booking/availability` áp dụng `max_sessions_per_week` (lọc bỏ tuần đã đầy và tự nhảy sang Thứ 2 tuần kế tiếp theo `existingSessionStartsUtc`); giao diện đặt lịch `/book/[magicToken]` tự động quét Buổi 1 khi mở trang, tự động chuyển & quét Buổi $k+1$ sau khi chọn xong Buổi $k$, và hiển thị đầy đủ khung giờ `HH:mm – HH:mm • Thứ, DD/MM/YYYY (X phút)` trên mọi thẻ lịch.
- **Dời lịch (FR-08/FR-09) bắt buộc chọn từ khung giờ khả dụng thực tế**: Thay ô nhập tự do `datetime-local` trên `/book/[magicToken]` bằng trình quét khung giờ thực tế từ `/api/booking/availability` (loại trừ chính buổi đang dời qua `excludeBookedSessionIds`), áp dụng cho cả buổi đơn lẻ lẫn chuỗi Domino phía sau; API `/api/reschedule` kiểm tra chống trùng Giảng viên & phòng One Zoom (±10p), gán lại `session_task_assignments` + `zoom_id` mới và tự động đồng bộ lên **Freedom – Lịch chung**.
- **Chuyển cơ sở dữ liệu về thẳng Cloudflare D1** (`@prisma/adapter-d1` + binding `env.DB`, SQLite local cho dev, migration SQL tại `migrations/0001_init_d1.sql`, ghi nhận tại `docs/adr/0002-cloudflare-d1-database.md`).
- **Bỏ cơ chế auto-complete sau 24 giờ**: Mọi phiên quá giờ kết thúc chuyển sang `PENDING_CONFIRMATION` (Chờ xác nhận) bắt buộc Giảng viên (hoặc Admin xác nhận thay) bấm `[Xác nhận Hoàn thành]`.
### Added
- **Thiết lập Khung giờ Làm việc & Không làm việc / Giờ nghỉ bắt buộc mặc định của Giảng viên (FR-02)**:
  - Tạo API `PUT /api/staff/working-hours` (cho phép Giảng viên tự cấu hình hoặc Admin/Operator cấu hình hộ, ghi `AuditLog`) và component [StaffWorkingHoursEditor.tsx](file:///f:/V%E1%BA%ACN%20H%C3%80NH%20AGENT%20OS/src/components/StaffWorkingHoursEditor.tsx) gắn ở cả `/trainer` (tab **Giờ làm & Nghỉ mặc định**) lẫn `/admin` (form **Sửa nhân sự**).
- **Chuyển tuần / chuyển tháng & Sửa lọc Giảng viên trên Lịch dạng lưới (`/reports`)**:
  - Sửa `GET /api/reports/calendar`: khử trùng lặp `staffIds` khi 1 buổi có nhiều đầu việc cùng 1 GV, bổ sung đầy đủ `staff_schedule_events` (lịch bận khác / Google Calendar) và `staffNames` của `MasterEvent`.
  - Bổ sung thanh chuyển **← Tuần trước / Tuần sau →** và **← Tháng trước / Tháng sau →** trên `/reports`.
- **Phân loại danh mục Đầu việc (`task_library.category`, migration `0006_task_category.sql`) & Nâng cấp Quản trị Tìm kiếm / Lọc nhanh / Phân trang**:
  - Thêm cột `category` cho Kho đầu việc (hỗ trợ gợi ý nhanh hoặc nhập danh mục mới khi thêm/sửa).
  - Thêm bộ chọn nhiều có tìm kiếm & lọc danh mục ([SearchableCheckList.tsx](file:///f:/V%E1%BA%ACN%20H%C3%80NH%20AGENT%20OS/src/components/SearchableCheckList.tsx)) cho mọi form gán Đầu việc / Giảng viên (Nhân sự, Program Templates, Sự kiện định kỳ).
  - Hiển thị đầy đủ danh sách badge Đầu việc đảm nhận ngay trên từng thẻ Nhân sự, nâng cấp form Sửa nhân sự hiển thị đủ Họ tên, SĐT, Trạng thái, Định mức giờ/tuần, Vai trò kiêm nhiệm và Đầu việc đảm nhận.
  - Bổ sung thanh tìm kiếm, chip lọc nhanh theo trạng thái/nhóm/danh mục/tier và phân trang trên toàn bộ các tab `/admin`.
- **Quản lý Lịch đã lên của Học viên cho Quản trị viên, CSKH & Giảng viên/Staff**:
  - Mở quyền truy cập `/reports` (Báo cáo & Lịch HV) cho `STAFF` bên cạnh `ADMIN` và `OPERATOR`.
  - Bổ sung API `/api/booked-sessions` (phân trang + lọc theo học viên/giảng viên/trạng thái) và `/api/booked-sessions/[id]` (`PATCH` sửa tiêu đề, giảng viên, phòng Zoom, trạng thái; `DELETE` xóa buổi học + gỡ khỏi Freedom – Lịch chung + ghi `AuditLog`).
  - Thêm tab **Lịch Học viên** ([StudentSessionsManager.tsx](file:///f:/V%E1%BA%ACN%20H%C3%80NH%20AGENT%20OS/src/components/StudentSessionsManager.tsx)) tại `/reports` hỗ trợ đầy đủ **Xem, Sửa, Dời lịch (quét khung giờ khả dụng + Override nội bộ) và Xóa**.
- **Kênh nhắc nhở đa tầng (FR-12) & Nhắc xác nhận hoàn thành quá 2 giờ (SRS v1.1 Rule 4A)**:
  - Thêm bảng `reminder_logs` (migration `migrations/0005_reminder_logs.sql`) với unique index theo `window_key` đảm bảo gửi idempotent không trùng lặp.
  - Xây dựng bộ điều phối nhắc lịch `src/lib/reminders.ts` (Email Resend/Webhook, Telegram Bot API kèm nút vào thẳng Zoom/Webhook, Zalo ZNS Webhook) và endpoint cron bảo mật `/api/cron/reminders` (xác thực `CRON_SECRET` hoặc phiên `ADMIN`/`OPERATOR`, khóa đồng thời bằng Distributed Lock).
  - Thêm API danh sách nhật ký có phân trang `/api/reminders` và tab **Nhắc lịch (FR-12)** trên Cổng Quản trị (`/admin`) kèm nút chạy quét thủ công & thống kê KPI.
- **Bảo mật Google OAuth + HMAC-SHA256 `HttpOnly` Session + RBAC Edge Middleware (`src/middleware.ts`, `src/lib/session.ts`)**: Chặn tuyệt đối người chưa đăng nhập truy cập trang & API nội bộ (`401`/`/login`); Học viên đăng nhập Google tự mở thẳng lịch `/book/<magicToken>` của chính mình.
- **Hỗ trợ Đa vai trò (Multi-Role `users.roles`, migration `0004_user_multi_roles.sql`)**: Một tài khoản có thể kiêm nhiệm nhiều vai trò (ví dụ `ADMIN` + `STAFF`).
- **Hợp nhất quản lý Học viên duy nhất tại Cổng CSKH (`/operator`)** + gửi Email Magic Link tự động ([src/lib/email.ts](file:///f:/VẬN%20HÀNH%20AGENT%20OS/src/lib/email.ts), Resend / Webhook / Gmail fallback).
- **Đồng bộ 2 chiều Idempotent & Dọn trùng cho Lịch chung (`Freedom – Lịch chung`)**: Chống nhân bản sự kiện bằng deterministic Event ID (`PUT`/`POST`) và kéo lịch bận ngoài (kể cả sự kiện cả ngày) vào `staff_schedule_events` để khóa booking.
- **Đầy đủ Sửa (`PATCH`) & Xóa (`DELETE`) trên mọi thẻ dữ liệu** và cô lập tuyệt đối giao diện Magic Link học viên.
- **Bổ sung phân trang (`parsePagination`) & mã lỗi chuẩn hóa (`apiErrorResponse`)** cho toàn bộ API danh sách (`staff`, `templates`, `zoom-pool`, `trainer/schedule`, `tasks`, `enrollments`, `staff/events`, `master-events`, `users`, `audit-logs`).
- **Liên kết Kho đầu việc với Sự kiện định kỳ (`master_events.task_ids`)**: Cho phép chọn nhiều đầu việc mặc định & giảng viên phụ trách cho các ca Group/Cohort sẵn có (kèm migration D1 `0003_master_event_tasks.sql`), tự động gắn vào buổi học khi học viên đặt ca `GROUP_RECURRING` và đồng bộ mô tả đầu việc lên **Freedom – Lịch chung**.
- **Chọn nhiều đầu việc & chế độ Nối tiếp/Song song** trong trình dựng Program Template (`/admin`).
- **Tích hợp Lịch chung `Freedom – Lịch chung` (`e3eea5b0...882@group.calendar.google.com`)**: Tự động đẩy buổi Coaching (không lộ Host Key), công việc phân hệ khác của Staff, Sự kiện định kỳ & Cảnh báo Overtime Overlap Alert lên lịch chung kèm nhắc lịch 30p/10p (hỗ trợ Google Service Account JWT WebCrypto & OAuth Refresh Token), kèm nút đồng bộ hàng loạt tại `/trainer` và `/reports`.
- **Phân hệ Quản trị Con người & Audit Log (SRS v1.1)**: CRUD tách biệt 3 nhóm Admin/Operator (phân quyền chi tiết + Audit Log), Trainer/Staff (kỹ năng, định mức giờ/tuần, Active/On Leave, Google Calendar status), Student (SĐT/Zalo, lịch sử gói, cấp lại Magic Link, khóa đặt lịch, công nợ).
- **Báo cáo Calendar Grid View (GMT+7)**: Lịch Tuần (07:00–23:00 × T2–CN, mã màu 4 loại, lọc Giảng viên/Phòng Zoom) & Lịch Tháng (cảnh báo đỏ chạm trần 5h / thiếu Zoom + phóng to chi tiết ngày).
- **Responsive Desktop & Mobile**: Giỏ lịch 2 cột trên Desktop / Bottom Drawer trên Mobile; Lịch tuần 7 cột / Day-by-Day Agenda trên Mobile; Action Card 1 chạm cho Giảng viên.
- **Quản lý Overtime & Overlap Alert**: Thuật toán `evaluateOvertimeImpact()` phát hiện đè ca kế tiếp hoặc phá vỡ nghỉ 1,5h sau 5h, tách rõ cột Planned Hours vs Actual Hours + Overtime trên báo cáo FR-14 & CSV.
- Áp dụng bộ quy tắc chuẩn hóa `AGENTS.md` cho toàn dự án (`project_mode: PRODUCTION`).
- Tạo nguồn đọc & kiểm tra biến môi trường duy nhất tại `src/config/env.ts` (chặn thiếu `ENCRYPTION_KEY` ở production) kèm bộ test `src/config/env.test.ts`.
- Chuẩn hóa phân trang (`limit`/`offset`, trần 200) và format lỗi có mã lỗi qua `src/lib/api-error.ts` cho các API danh sách.
- Bổ sung tài liệu kiến trúc `docs/ARCHITECTURE.md`, thuật ngữ `docs/GLOSSARY.md` và quyết định kiến trúc `docs/adr/0001-neon-driver-adapter-cloudflare.md`.
- Tích hợp phân hệ lịch sự kiện & công việc đa phân hệ của nhân sự (`staff_schedule_events`) chặn booking và tính quy tắc 5h/1.5h.
- Triển khai production live trên Cloudflare Workers (`https://lichhoc.conuongai.workers.dev`) kết nối Neon PostgreSQL qua `@prisma/adapter-neon`.
