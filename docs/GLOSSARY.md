# Thuật Ngữ Nghiệp Vụ (GLOSSARY.md)

| Thuật ngữ | Định nghĩa chuẩn trong hệ thống |
| :--- | :--- |
| **Program Template** | Bản mẫu gốc của một gói chương trình (`COMMUNITY`, `PRO`, `ELITE`) quy định thời hạn (`4W/8W/3M/6M/12M`), mật độ buổi/tuần, khoảng cách tối thiểu giữa 2 buổi và chuỗi $N$ buổi học. |
| **Upfront Batch Booking** | Cơ chế bắt buộc học viên chọn lịch đủ toàn bộ chuỗi Buổi 1 → Buổi $N$ ngay trong lần đặt đầu tiên mới được xác nhận. |
| **Work Streak (5h / 1.5h Rule)** | Chuỗi làm việc liên tục của nhân sự; hai ca liên tiếp có khoảng nghỉ `< 90` phút được gộp cùng một chuỗi và tổng thời lượng chuỗi không được vượt quá `300` phút (5 giờ). |
| **Zero-Gap Slot Scoring** | Thuật toán ưu tiên ghép lịch liền kề (`+100`), phạt nặng khoảng trống vụn micro-gap (`-80`) và cân bằng tải tuần (`+0..+30`). |
| **One Zoom Bin-Packing** | Thuật toán cấp phát phòng họp tĩnh One Zoom có đệm `±10` phút, kiểm soát trần `MAX_CONCURRENT_ZOOM` và ưu tiên gom vào phòng vừa kết thúc ca trước gần nhất. |
| **Domino Reschedule (Cách 1)** | Khi dời Buổi $k$ sang mốc mới vượt hoặc trùng Buổi $k+1$, hệ thống bắt buộc học viên chọn lại toàn bộ các buổi phía sau ($k+1 \dots N$) theo thứ tự tăng dần và không vượt `End_Date`. |
| **Staff Schedule Event** | Lịch sự kiện / công việc của nhân sự đến từ các phân hệ khác (`OPERATIONS`, `SALES_CONSULTATION`, `INTERNAL_MEETING`, `PERSONAL_LEAVE`...) dùng để chặn khung giờ booking và mở rộng quản lý công việc đa phân hệ. |
| **Magic Link** | Đường dẫn cá nhân hóa gắn `magic_token` duy nhất cho từng hồ sơ ghi danh (`Enrollment`) để học viên truy cập đặt lịch. |
