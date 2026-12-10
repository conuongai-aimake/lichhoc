-- Idempotent initial seed for Cloudflare D1 (lichhoc-db-prod)
INSERT OR IGNORE INTO "system_settings" ("key", "value", "updated_at") VALUES
  ('MAX_CONCURRENT_ZOOM', '5', CURRENT_TIMESTAMP),
  ('RESCHEDULE_FEE_VND', '200000', CURRENT_TIMESTAMP);

INSERT OR IGNORE INTO "users" ("id", "email", "full_name", "phone_zalo", "role", "permissions", "booking_locked", "fee_balance_vnd", "timezone", "status", "created_at", "updated_at") VALUES
  ('usr_admin_1', 'admin@coaching.vn', 'Nguyễn Minh Quản Trị', '0901000001', 'ADMIN', '{"canManageTemplates":true,"canApproveRescheduleFee":true,"canViewReportsOnly":false}', 0, 0, 'Asia/Ho_Chi_Minh', 'ACTIVE', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('usr_operator_1', 'cskh@coaching.vn', 'Trần Thu Hà (CSKH)', '0901000002', 'OPERATOR', '{"canManageTemplates":false,"canApproveRescheduleFee":true,"canViewReportsOnly":false}', 0, 0, 'Asia/Ho_Chi_Minh', 'ACTIVE', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('usr_trainer_1', 'mentor.an@coaching.vn', 'Lê Hoàng An (Senior Coach)', '0901000003', 'STAFF', '{}', 0, 0, 'Asia/Ho_Chi_Minh', 'ACTIVE', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('usr_trainer_2', 'mentor.linh@coaching.vn', 'Phạm Thùy Linh (Technical Mentor)', '0901000004', 'STAFF', '{}', 0, 0, 'Asia/Ho_Chi_Minh', 'ACTIVE', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('usr_student_1', 'hocvien.nam@gmail.com', 'Đỗ Hải Nam', '0909888777', 'STUDENT', '{}', 0, 0, 'Asia/Ho_Chi_Minh', 'ACTIVE', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP);

INSERT OR IGNORE INTO "task_library" ("id", "name", "description", "duration_minutes", "buffer_minutes", "required_skill_tags", "created_at", "updated_at") VALUES
  ('task_diagnostic', 'Đánh giá đầu vào & Thiết lập mục tiêu', 'Phân tích hiện trạng và xây lộ trình đồng hành cá nhân hóa', 60, 15, '["coaching","onboarding"]', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('task_tech_setup', 'Cấu hình hệ thống & Thực hành trực tiếp', 'Cầm tay chỉ việc triển khai công cụ', 45, 15, '["technical","implementation"]', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('task_review', 'Review tiến độ & Tối ưu KPI', 'Đo lường kết quả và hiệu chỉnh kế hoạch tuần kế tiếp', 60, 10, '["coaching","review"]', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP);

INSERT OR IGNORE INTO "staff_profiles" ("id", "user_id", "capable_task_ids", "weekly_working_hours", "weekly_hours_quota", "mandatory_rest_blocks", "external_busy_blocks", "calendar_sync_channel_id", "calendar_connection_status", "updated_at") VALUES
  ('sp_trainer_1', 'usr_trainer_1', '["task_diagnostic","task_review","task_tech_setup"]', '{"1":[{"start":"08:30","end":"21:00"}],"2":[{"start":"08:30","end":"21:00"}],"3":[{"start":"08:30","end":"21:00"}],"4":[{"start":"08:30","end":"21:00"}],"5":[{"start":"08:30","end":"21:00"}],"6":[{"start":"09:00","end":"17:00"}]}', 40, '[{"dayOfWeek":1,"start":"12:00","end":"13:30","reason":"Nghỉ trưa bắt buộc"},{"dayOfWeek":2,"start":"12:00","end":"13:30","reason":"Nghỉ trưa bắt buộc"},{"dayOfWeek":3,"start":"12:00","end":"13:30","reason":"Nghỉ trưa bắt buộc"},{"dayOfWeek":3,"start":"18:00","end":"22:00","reason":"Nghỉ tối thứ 4"},{"dayOfWeek":4,"start":"12:00","end":"13:30","reason":"Nghỉ trưa bắt buộc"},{"dayOfWeek":5,"start":"12:00","end":"13:30","reason":"Nghỉ trưa bắt buộc"}]', '[]', 'gcal-channel-trainer-an', 'CONNECTED', CURRENT_TIMESTAMP),
  ('sp_trainer_2', 'usr_trainer_2', '["task_tech_setup","task_review"]', '{"1":[{"start":"08:30","end":"21:00"}],"2":[{"start":"08:30","end":"21:00"}],"3":[{"start":"08:30","end":"21:00"}],"4":[{"start":"08:30","end":"21:00"}],"5":[{"start":"08:30","end":"21:00"}]}', 35, '[{"dayOfWeek":1,"start":"12:00","end":"13:30","reason":"Nghỉ trưa"},{"dayOfWeek":2,"start":"12:00","end":"13:30","reason":"Nghỉ trưa"},{"dayOfWeek":3,"start":"12:00","end":"13:30","reason":"Nghỉ trưa"},{"dayOfWeek":4,"start":"12:00","end":"13:30","reason":"Nghỉ trưa"},{"dayOfWeek":5,"start":"12:00","end":"13:30","reason":"Nghỉ trưa"}]', '[]', 'gcal-channel-trainer-linh', 'CONNECTED', CURRENT_TIMESTAMP);

INSERT OR IGNORE INTO "zoom_pool" ("id", "label", "meeting_url", "meeting_id", "passcode", "host_key", "capacity_tier", "status", "created_at", "updated_at") VALUES
  ('zoom_100_a', 'One Zoom Room 01 (1:1 / Small Group)', 'https://zoom.us/j/8110001111', '811 000 1111', '202601', '26d0d9249f8364b8578d1e1e:7f9417fc191a0fc20152a86dfbd2ab6a:1c5a9187dc4a', 100, 'ACTIVE', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('zoom_100_b', 'One Zoom Room 02 (1:1 / Small Group)', 'https://zoom.us/j/8110002222', '811 000 2222', '202602', '155b255bf77cab29bed52dad:1d0d7822fcb9af93f05c9d7f105d9ace:0d0016d89761', 100, 'ACTIVE', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('zoom_300_a', 'One Zoom Hall 300 (Group & Cohort)', 'https://zoom.us/j/8330003333', '833 000 3333', '300888', '04fdfce8ed57097aa9976722:715a185625673f66affde688e5d7bcfa:a9ba511d5d45', 300, 'ACTIVE', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP);

INSERT OR IGNORE INTO "program_templates" ("id", "name", "tier", "duration_preset", "max_sessions_per_week", "min_hours_between_sessions", "free_reschedule_limit", "auto_cohort_tiers", "created_at", "updated_at") VALUES
  ('tpl_pro_8w', 'Gói Đồng Hành PRO (8 Tuần)', 'PRO', '8W', 2, 24, 2, '["COMMUNITY","PRO"]', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP);

INSERT OR IGNORE INTO "template_sessions" ("id", "template_id", "sequence_order", "title", "session_mode", "task_ids", "execution_type") VALUES
  ('ts_pro_1', 'tpl_pro_8w', 1, 'Buổi 1: Đánh giá đầu vào & Thiết lập mục tiêu (1:1)', 'ONE_ON_ONE', '["task_diagnostic"]', 'SEQUENTIAL'),
  ('ts_pro_2', 'tpl_pro_8w', 2, 'Buổi 2: Thực hành cấu hình hệ thống (1:1 ghép 2 việc)', 'ONE_ON_ONE', '["task_tech_setup","task_review"]', 'SEQUENTIAL'),
  ('ts_pro_3', 'tpl_pro_8w', 3, 'Buổi 3: Group Coaching Hỏi Đáp Tuần', 'GROUP_RECURRING', '["task_review"]', 'SEQUENTIAL'),
  ('ts_pro_4', 'tpl_pro_8w', 4, 'Buổi 4: Tổng kết & Tối ưu KPI (1:1)', 'ONE_ON_ONE', '["task_review"]', 'SEQUENTIAL');

INSERT OR IGNORE INTO "master_events" ("id", "title", "event_type", "allowed_tiers", "start_time_utc", "end_time_utc", "trainer_ids", "zoom_id", "max_capacity", "created_at", "updated_at") VALUES
  ('evt_group_weekly_1', 'Group Coaching Tuần — Giải đáp thực chiến', 'GROUP_RECURRING', '["PRO","ELITE"]', '2026-12-16T12:00:00.000Z', '2026-12-16T13:30:00.000Z', '["usr_trainer_1"]', 'zoom_300_a', 25, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('evt_cohort_pro_1', 'Workshop Định Kỳ PRO — Hệ thống hóa Quy trình', 'COHORT_EVENT', '["PRO","ELITE"]', '2026-12-20T13:00:00.000Z', '2026-12-20T15:00:00.000Z', '["usr_trainer_1","usr_trainer_2"]', 'zoom_300_a', 200, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP);
