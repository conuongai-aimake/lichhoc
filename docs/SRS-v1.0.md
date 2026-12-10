# TÀI LIỆU ĐẶC TẢ YÊU CẦU PHẦN MỀM (SRS)

- **Tên hệ thống**: Hệ thống Điều phối Chương trình Đồng hành & Đặt lịch Đào tạo Lai (Hybrid Coaching & Training Orchestrator)
- **Phiên bản**: 1.0
- **Ngày ban hành**: 10/12/2026

## 1. Tổng quan hệ thống
Xây dựng nền tảng web quản trị và điều phối lịch đồng hành cho khách hàng theo mô hình kết hợp giữa Coaching 1:1 linh hoạt, Group Coaching cố định theo tuần, và Sự kiện đào tạo định kỳ theo cấp độ gói (`COMMUNITY`, `PRO`, `ELITE`). Hệ thống tự động hóa việc ghép cặp nhân sự triển khai theo thuật toán chống phân mảnh thời gian, cấp phát tài nguyên phòng họp tĩnh từ nền tảng One Zoom, đồng bộ 2 chiều với Google Calendar, kiểm soát kỷ luật dời lịch và xuất báo cáo vận hành tập trung theo múi giờ GMT+7.

### Phân quyền (Actors)
- **Admin**: Cấu hình kho việc, quản lý kho link One Zoom, tạo bản mẫu gói (Program Template), điều phối nhân sự, cấu hình sự kiện định kỳ và xem toàn bộ báo cáo.
- **Operator (CSKH)**: Tạo hồ sơ ghi danh khách hàng, gán gói chương trình, gửi Magic Link đặt lịch, xử lý ngoại lệ đổi lịch/thu phí và theo dõi tiến độ học viên.
- **Trainer / Mentor (Staff)**: Khai báo khung giờ nghỉ bắt buộc, đồng bộ lịch bận cá nhân từ Google Calendar, nhận lịch phân công tự động, xem Host Key phòng Zoom và thực hiện điểm danh thủ công sau buổi học.
- **Student**: Đăng nhập qua Magic Link + Google OAuth, đặt trọn gói chuỗi các buổi học ngay từ đầu, tham gia lớp học qua link Zoom và thao tác dời lịch trong hạn mức cho phép.

## 2. Kiến trúc dữ liệu cốt lõi
PostgreSQL với toàn bộ trường `TIMESTAMP` lưu chuẩn UTC: `users`, `task_library`, `staff_profiles`, `zoom_pool`, `program_templates`, `template_sessions`, `master_events`, `enrollments`, `booked_sessions`, `session_task_assignments`, `reschedule_logs`.

## 3. Thuật toán cốt lõi
1. **Ràng buộc sức khỏe nhân sự (5h / 1.5h Rule)**: Gom nhóm Work Streaks nếu khoảng nghỉ `< 90` phút; loại trừ nếu tổng thời lượng chuỗi `> 300` phút.
2. **Chấm điểm Khớp liền lịch (Zero-Gap Slot Scoring)**: `Score(S) = P_adjacent (+100) - P_micro_gap (-80) + P_load_balance (+0..+30)`.
3. **Cấp phát Kho Link One Zoom**: Trần `MAX_CONCURRENT_ZOOM`, đệm `±10` phút, nguyên tắc Bin-Packing gom phòng.
