# TÀI LIỆU ĐẶC TẢ YÊU CẦU PHẦN MỀM (SRS)

**Tên hệ thống:** Hệ thống Điều phối Chương trình Đồng hành & Đặt lịch Đào tạo Lai (Hybrid Coaching & Training Orchestrator)

**Phiên bản:** 2.0 (Cập nhật Quản trị Người dùng, Lịch lưới Tuần/Tháng, Responsive UI & Cơ chế Overtime/Xác nhận hoàn thành)

**Ngày ban hành:** 10/12/2026

## 1. TỔNG QUAN HỆ THỐNG (SYSTEM OVERVIEW)

### 1.1. Mục tiêu & Phạm vi

Xây dựng nền tảng web quản trị và điều phối lịch đồng hành cho khách hàng theo mô hình kết hợp giữa **Coaching 1:1 linh hoạt**, **Group Coaching cố định theo tuần**, và **Sự kiện đào tạo định kỳ theo cấp độ gói** (ví dụ: *Cộng đồng*, *Pro*, *Elite*). Hệ thống tự động hóa việc ghép cặp nhân sự triển khai theo thuật toán chống phân mảnh thời gian, cấp phát tài nguyên phòng họp tĩnh từ nền tảng **One Zoom**, đồng bộ 2 chiều với **Google Calendar**, kiểm soát kỷ luật dời lịch, ghi nhận thời lượng thực tế (Overtime) gắn với xác nhận hoàn thành bắt buộc và xuất báo cáo vận hành trực quan (dạng bảng & dạng lưới lịch) tập trung theo múi giờ **GMT+7** trên cả máy tính và điện thoại.

### 1.2. Phân quyền Người dùng (Actors)

1. **Quản trị viên hệ thống (Admin):** Toàn quyền quản trị danh mục con người (Admin, Operator, Trainer, Student), cấu hình kho việc, quản lý kho link One Zoom, tạo bản mẫu gói (Program Template), điều phối nhân sự, cấu hình sự kiện định kỳ và xem toàn bộ báo cáo.

2. **Nhân viên Tư vấn / CSKH (Operator):** Quản lý hồ sơ học viên, gán gói chương trình, gửi/cấp lại Magic Link đặt lịch, xử lý ngoại lệ đổi lịch/thu phí và theo dõi tiến độ học viên.

3. **Giảng viên / Nhân sự triển khai (Trainer / Mentor):** Khai báo khung giờ nghỉ bắt buộc, đồng bộ lịch bận cá nhân từ Google Calendar, nhận lịch phân công tự động, xem Host Key phòng Zoom, ghi nhận thời gian thực tế và bắt buộc bấm xác nhận hoàn thành sau mỗi phiên làm việc.

4. **Học viên / Khách hàng (Student):** Đăng nhập qua Magic Link + Google OAuth, đặt trọn gói chuỗi các buổi học ngay từ đầu, tham gia lớp học qua link Zoom và thao tác dời lịch trong hạn mức cho phép.

## 2. KIẾN TRÚC DỮ LIỆU CỐT LÕI (DATABASE SCHEMA)

Hệ thống sử dụng cơ sở dữ liệu quan hệ (PostgreSQL). Toàn bộ trường thời gian (`TIMESTAMP`) bắt buộc lưu trữ ở chuẩn **UTC**.

| Tên Bảng | Các Trường Dữ Liệu Chính (Columns) | Khóa & Ràng Buộc (Constraints) | 
| ----- | ----- | ----- | 
| **`users`** | `id`, `email` (Google), `phone_zalo`, `full_name`, `role` (`ADMIN`, `OPERATOR`, `STAFF`, `STUDENT`), `timezone`, `google_refresh_token`, `status` (`ACTIVE`, `INACTIVE`, `ON_LEAVE`), `created_at` | `email` UNIQUE. | 
| **`task_library`** | `id`, `name`, `description`, `duration_minutes`, `buffer_minutes`, `required_skill_tags` | Kho đầu việc tiêu chuẩn. | 
| **`staff_profiles`** | `user_id`, `capable_task_ids` (JSONB), `weekly_working_hours` (JSONB), `mandatory_rest_blocks` (JSONB), `max_weekly_hours`, `calendar_sync_status`, `calendar_sync_channel_id` | Khai báo chuyên môn, giờ làm và giờ nghỉ cố định. | 
| **`zoom_pool`** | `id`, `label`, `meeting_url`, `meeting_id`, `passcode`, `host_key`, `capacity_tier` (`100`, `300`, `500`), `status` | Kho link tĩnh từ nền tảng One Zoom. | 
| **`program_templates`** | `id`, `name`, `tier` (`COMMUNITY`, `PRO`, `ELITE`), `duration_preset` (`4W`, `8W`, `3M`, `6M`, `12M`), `max_sessions_per_week`, `min_hours_between_sessions`, `free_reschedule_limit` (mặc định `2`), `auto_cohort_tiers` (JSONB) | Bản mẫu thiết kế gốc cho từng gói. | 
| **`template_sessions`** | `id`, `template_id`, `sequence_order` (1..N), `title`, `session_mode` (`ONE_ON_ONE`, `GROUP_RECURRING`), `task_ids` (JSONB - danh sách việc nối tiếp), `execution_type` (`SEQUENTIAL`, `PARALLEL`) | Cấu trúc từng buổi trong bản mẫu gói. | 
| **`master_events`** | `id`, `title`, `event_type` (`GROUP_RECURRING`, `COHORT_EVENT`), `allowed_tiers` (JSONB), `start_time_utc`, `end_time_utc`, `trainer_ids` (JSONB), `zoom_id`, `max_capacity` | Sự kiện cố định hàng tuần hoặc theo lịch chương trình. | 
| **`enrollments`** | `id`, `student_id`, `template_id`, `start_date`, `end_date`, `magic_token`, `reschedule_used_count` (mặc định `0`), `is_initial_booked` (Boolean), `status` | Hồ sơ ghi danh cá nhân hóa của từng học viên. | 
| **`booked_sessions`** | `id`, `enrollment_id`, `master_event_id` (Nullable), `sequence_order`, `title`, `session_mode`, `planned_start_utc`, `planned_end_utc`, `actual_end_utc` (Nullable), `overtime_minutes` (mặc định `0`), `zoom_id`, `completion_status` (`SCHEDULED`, `PENDING_CONFIRMATION`, `COMPLETED`, `NO_SHOW`, `RESCHEDULED`), `confirmed_by_id`, `confirmed_at_utc`, `session_notes`, `rescheduled_from_id` | Chi tiết từng buổi học thực tế, lưu cả giờ kế hoạch và giờ kết thúc thực tế. | 
| **`session_task_assignments`** | `id`, `booked_session_id`, `task_id`, `staff_id`, `planned_start_utc`, `planned_end_utc`, `actual_duration_minutes` | Chi tiết phân công từng đầu việc trong 1 buổi cho nhân sự. | 
| **`reschedule_logs`** | `id`, `enrollment_id`, `actor_id`, `old_session_id`, `new_session_id`, `freed_start_utc`, `freed_end_utc`, `freed_staff_id`, `is_paid_reschedule`, `fee_amount`, `reallocated_status` | Nhật ký lịch hủy/dời làm trống thời gian nhân sự. | 
| **`audit_logs`** | `id`, `actor_id`, `action_type`, `target_table`, `target_id`, `changes_json`, `created_at_utc` | Nhật ký thao tác quản trị hệ thống. | 

## 3. ĐẶC TẢ CÁC PHÂN HỆ CHỨC NĂNG (FUNCTIONAL REQUIREMENTS)

### 3.1. Phân hệ Quản trị Con người & Danh mục Người dùng (User Directory)

* **FR-01 (Quản trị Nhân viên Nội bộ - Admin & Operator):**

  * Thêm mới, chỉnh sửa, phân quyền vai trò (`ADMIN`, `OPERATOR`) và khóa tài khoản nhân viên.

  * Ghi nhận toàn bộ lịch sử thao tác quan trọng (tạo gói, xác nhận thu phí, điều chỉnh lịch hộ) vào bảng `audit_logs`.

* **FR-02 (Quản trị Giảng viên & Nhân sự Triển khai - Trainer / Staff):**

  * Quản lý danh sách giảng viên/nhân sự: gán hoặc gỡ các hạng mục công việc trong `task_library` mà nhân sự đủ năng lực đảm nhận (`capable_task_ids`).

  * Cấu hình khung giờ làm việc chuẩn, khung giờ nghỉ cố định (hỗ trợ Admin cập nhật hộ khi nhân sự báo bận/nghỉ phép `ON_LEAVE`).

  * Giám sát trạng thái kết nối Google Calendar 2 chiều (`Đã đồng bộ` / `Mất kết nối` kèm nút gửi lại yêu cầu cấp quyền).

* **FR-03 (Quản trị Học viên / Khách hàng - Student):**

  * Tạo mới, tra cứu, cập nhật hồ sơ khách hàng (Họ tên, Email Google, Số điện thoại/Zalo nhận thông báo).

  * Xem tổng quan lịch sử tất cả các gói chương trình khách đã và đang tham gia, trạng thái thanh toán phí phát sinh và thao tác **Cấp lại Magic Link** mới (vô hiệu hóa link cũ) khi khách làm thất lạc.

### 3.2. Phân hệ Quản lý Kho việc & Kho Link One Zoom

* **FR-04 (Kho việc):** Admin tạo/sửa các hạng mục công việc với thời lượng tiêu chuẩn (phút) và thời gian đệm chuyển ca (`buffer_minutes`).

* **FR-05 (Đồng bộ Lịch cá nhân Nhân sự):** Nhân sự tự cấu hình khung giờ bắt buộc được nghỉ và kết nối Google Calendar cá nhân. Hệ thống thiết lập Webhook lắng nghe mọi sự kiện `Busy` để tự động khóa khung giờ tương ứng.

* **FR-06 (Quản lý Kho link One Zoom):**

  * Admin nhập danh sách link tĩnh từ One Zoom kèm `Meeting ID`, `Passcode`, `Host Key` và phân loại sức chứa (`<100`, `300`, `500`).

  * Cấu hình tham số `MAX_CONCURRENT_ZOOM` (tổng số phòng Zoom tối đa được phép chạy đồng thời trên cùng tài khoản One Zoom).

### 3.3. Phân hệ Template Gói & Kích hoạt Khách hàng

* **FR-07 (Tạo Program Template):** Admin tạo gói với thời hạn cố định (`4 tuần`, `8 tuần`, `3 tháng`, `6 tháng`, `12 tháng`), mật độ buổi/tuần, chuỗi $N$ buổi (`Buổi 1` $\rightarrow$ `Buổi N`), danh sách việc trong từng buổi và quyền lợi tự động tham gia các sự kiện định kỳ (`Cộng đồng`, `Pro`, `Elite`).

* **FR-08 (Kích hoạt Hồ sơ Khách hàng):**

  * Operator tạo hồ sơ ghi danh từ danh mục Học viên, chọn Template gói và `Ngày bắt đầu (Start_Date)`.

  * Hệ thống tự động tính `Ngày kết thúc (End_Date = Start_Date + Thời hạn gói)`, nhân bản (Clone) chuỗi $N$ buổi sang hồ sơ khách, tự động thêm email khách vào toàn bộ sự kiện định kỳ (`COHORT_EVENT`) thuộc quyền lợi gói diễn ra trong `[Start_Date, End_Date]`, và gửi **Magic Link** qua email/Zalo cho khách.

### 3.4. Phân hệ Đặt lịch Trọn gói Ngay từ Đầu (Upfront Batch Booking)

* **FR-09 (Xác thực & Múi giờ):** Khách mở Magic Link, đăng nhập đúng Email Google đã đăng ký. Hệ thống nhận diện múi giờ trình duyệt của khách và quy đổi toàn bộ khung giờ trống sang múi giờ này.

* **FR-10 (Đặt lịch tuần tự trọn gói** $N$ **buổi):**

  * Học viên bắt buộc phải chọn lịch cho **đầy đủ** $N$ **buổi theo đúng thứ tự từ Buổi 1 đến Buổi** $N$ ngay trong lần đặt đầu tiên mới được kích hoạt nút "Xác nhận toàn bộ lịch".

  * **Ràng buộc thứ tự & thời hạn:** `Buổi k+1` phải bắt đầu sau khi `Buổi k` kết thúc; `Buổi N` phải kết thúc trước `End_Date` của gói; tổng số buổi trong cùng 1 tuần không vượt quá `max_sessions_per_week`.

  * **Giữ chỗ tạm thời (Cart Locking):** Khóa tạm nhân sự và link One Zoom trong **15 phút** (Redis TTL) khi học viên đang chọn lịch vào giỏ.

### 3.5. Phân hệ Dời lịch & Quy tắc Domino (Reschedule Engine)

* **FR-11 (Điều kiện & Xử lý dời lịch dây chuyền - Cách 1):**

  * Nút "Dời lịch" chỉ mở khi `Thời điểm hiện tại <= Giờ bắt đầu buổi học - 24 giờ`.

  * Nếu học viên dời `Buổi k` sang mốc thời gian mới **vượt qua hoặc trùng** `Buổi k+1`, hệ thống bắt buộc học viên chọn lại lịch mới cho toàn bộ các buổi phía sau (`Buổi k+1` $\rightarrow$ `Buổi N`) theo đúng thứ tự tăng dần và không vượt quá `End_Date`.

* **FR-12 (Kiểm soát hạn mức & Thu phí):**

  * Mỗi hồ sơ ghi danh có `2 lượt đổi lịch miễn phí`. Từ **lượt thứ 3 trở đi**, hệ thống yêu cầu thanh toán phí đổi lịch (qua QR thanh toán hoặc xác nhận thu phí từ Operator) trước khi lưu lịch mới. Mọi thao tác dời/hủy đều ghi nhận vào `reschedule_logs`.

### 3.6. Phân hệ Đồng bộ Google Calendar, Nhắc nhở & Xác nhận Hoàn thành (Overtime)

* **FR-13 (Tạo & Cập nhật Sự kiện Google Calendar):**

  * Tạo sự kiện trên lịch của nhân sự phụ trách và mời email Google của học viên.

  * **Học viên:** Hiển thị link One Zoom (kèm Passcode), múi giờ khách + GMT+7. Nhắc nhở Calendar: **120 phút** và **15 phút** trước giờ bắt đầu.

  * **Nhân sự/Trainer:** Hiển thị thêm danh sách đầu việc, hồ sơ học viên và **Host Key (6 số)**. Nhắc nhở Calendar: **10 phút** trước giờ bắt đầu.

* **FR-14 (Kênh nhắc nhở đa tầng):** Gửi tin nhắn nhắc lịch qua Email / Zalo ZNS / Telegram trước 30 phút kèm nút vào thẳng phòng Zoom.

* **FR-15 (Bắt buộc Xác nhận Hoàn thành & Ghi nhận Thời gian Kéo dài - Overtime):**

  * **Không tự động hoàn thành:** Ngay khi qua `planned_end_utc`, trạng thái buổi học tự động chuyển sang **`Chờ xác nhận (PENDING_CONFIRMATION)`** và hiển thị thẻ cảnh báo nổi bật trên trang cá nhân của Giảng viên và Dashboard của Admin.

  * **Thao tác xác nhận & Nhập giờ thực tế:** Giảng viên/Nhân sự bắt buộc phải bấm nút **`[Xác nhận Hoàn thành]`** (hoặc `[Học viên Vắng mặt]`). Khi xác nhận hoàn thành, hệ thống hiển thị sẵn giờ kết thúc kế hoạch và cho phép chỉnh sửa **`Giờ kết thúc thực tế (actual_end_utc)`** nếu buổi làm việc kéo dài hơn dự kiến (tự động tính `overtime_minutes = actual_end_utc - planned_end_utc`) kèm ô nhập ghi chú buổi học.

  * **Cảnh báo xung đột Overtime:** Nếu thời gian kéo dài thực tế làm lấn sang giờ bắt đầu của ca kế tiếp hoặc làm chuỗi làm việc liên tục vượt trần **5 tiếng** (vi phạm khoảng nghỉ 1,5 tiếng), hệ thống lập tức bắn cảnh báo đỏ cho nhân sự và Admin để điều phối người hỗ trợ ca sau.

  * Hệ thống gửi thông báo nhắc nhở định kỳ mỗi 2 tiếng cho giảng viên nếu còn phiên chưa bấm xác nhận hoàn thành.

### 3.7. Phân hệ Báo cáo Quản trị & Lịch Lưới Trực quan (Cố định GMT+7)

Toàn bộ dữ liệu báo cáo và lịch hiển thị theo duy nhất múi giờ **Việt Nam (Asia/Ho_Chi_Minh - GMT+7)**.

* **FR-16 (Chế độ Xem Lịch Tuần & Lịch Tháng Dạng Lưới - Calendar Grid View):**

  * **Lịch Tuần Dạng Lưới:** Trục dọc khung giờ (07:00 – 23:00), trục ngang Thứ 2 – Chủ Nhật. Mã hóa màu sắc phân biệt *1:1 Coaching*, *Group Coaching*, *Sự kiện Cộng đồng/Pro/Elite*, *Phiên chờ xác nhận hoàn thành* và *Giờ nghỉ bắt buộc 1,5h*. Hỗ trợ lọc theo từng Giảng viên hoặc từng Phòng One Zoom.

  * **Lịch Tháng Dạng Lưới:** Hiển thị tổng quan các ngày trong tháng, thống kê số lượng ca mỗi ngày và gắn cờ cảnh báo đỏ cho những ngày có nhân sự chạm trần 5 tiếng hoặc thiếu phòng Zoom; bấm vào từng ngày để xem chi tiết.

* **FR-17 (Báo cáo Giờ làm việc Nhân sự - Dạng bảng & Xuất Excel/CSV):** Lọc theo **Ngày / Tuần / Tháng**; tách bạch rõ 2 chỉ số: **Tổng giờ kế hoạch (Planned Hours)** và **Tổng giờ thực tế (Actual Hours - bao gồm Overtime)**, phân loại theo hình thức (1:1, Group, Sự kiện lớn), số phiên chưa xác nhận hoàn thành và tỷ lệ lấp đầy quỹ giờ mở.

* **FR-18 (Báo cáo Tiến độ & Lịch học Học viên):** Tra cứu theo từng học viên; hiển thị toàn bộ chuỗi $N$ buổi (giờ kế hoạch, giờ thực tế, nội dung việc, nhân sự phụ trách, link Zoom, trạng thái xác nhận hoàn thành) và số lượt đổi lịch đã dùng (`x/2`).

* **FR-19 (Báo cáo Lịch hủy & Điều chỉnh gây Trống lịch):** Thống kê các khung giờ của nhân sự bị giải phóng do học viên dời/hủy lịch; theo dõi trạng thái khung giờ trống đó đã được khách hàng khác đặt bù vào hay chưa (`Đã lấp đầy` / `Còn trống`).

## 4. YÊU CẦU GIAO DIỆN ĐA THIẾT BỊ (RESPONSIVE UI/UX)

Hệ thống thiết kế theo chuẩn **Responsive Web Design**, tương thích mượt mà trên cả **Máy tính (Desktop)** và **Điện thoại di động (Mobile)**:

1. **Trên Máy tính (Desktop $\ge 1024\text{px}$):**

   * Màn hình đặt lịch trọn gói của học viên bố cục 2 cột: Cột trái là **Bảng lịch chọn giờ**, cột phải là **Giỏ lịch (Schedule Cart)** cố định giúp theo dõi xuyên suốt từ Buổi 1 đến Buổi $N$.

   * Lịch tuần dạng lưới hiển thị đầy đủ 7 cột ngày song song trên một khung hình.

2. **Trên Điện thoại (Mobile $< 768\text{px}$):**

   * **Cổng Học viên:** Giỏ lịch trọn gói thu gọn thành thanh trượt dưới đáy màn hình (**Bottom Drawer**) hiển thị tiến độ (`Đã chọn 3/8 buổi`).

   * **Cổng Giảng viên:** Đưa danh sách các phiên ở trạng thái `Chờ xác nhận (PENDING_CONFIRMATION)` lên đầu trang chủ dưới dạng thẻ thao tác lớn (**Action Card**) để giảng viên bấm xác nhận hoàn thành và nhập giờ kết thúc thực tế chỉ bằng 1 tay ngay sau khi tắt Zoom.

   * **Lịch lưới trên Mobile:** Lịch tuần tự động chuyển sang chế độ **cuộn ngang từng ngày (Day-by-Day Swipe)** hoặc dạng danh sách theo ngày (**Agenda View**) để đảm bảo chữ và khung giờ luôn rõ nét, dễ bấm.

## 5. ĐẶC TẢ THUẬT TOÁN CỐT LÕI (CORE ALGORITHMS)

### 5.1. Thuật toán Kiểm tra Ràng buộc Sức khỏe Nhân sự (5h / 1.5h Rule)

Khi xét khả năng nhận một ca mới $[t_{\text{start}}, t_{\text{end}}]$ trong ngày $D$ cho nhân sự $S$:

1. Lấy toàn bộ các ca đã chốt (và các ca đã hoàn thành tính theo `actual_end_utc`) của nhân sự $S$ trong ngày $D$, hợp nhất với ca đang xét và sắp xếp tăng dần.

2. Gom nhóm thành các **Chuỗi làm việc liên tục (Work Streaks)**: Hai ca liên tiếp $C_i$ và $C_{i+1}$ thuộc cùng 1 chuỗi nếu khoảng nghỉ giữa chúng nhỏ hơn 90 phút:
   

   $$
   \text{Start}(C_{i+1}) - \text{End}(C_i) < 90\text{ phút}
   $$

3. Tính tổng thời lượng của từng chuỗi làm việc liên tục:
   

   $$
   \text{StreakDuration} = \sum (\text{End}(C_j) - \text{Start}(C_j))
   $$

4. Nếu tồn tại bất kỳ chuỗi nào có $\text{StreakDuration} > 300\text{ phút (5 tiếng)}$, khung giờ $[t_{\text{start}}, t_{\text{end}}]$ bị loại bỏ đối với nhân sự $S$.

### 5.2. Thuật toán Chấm điểm Khớp liền lịch (Zero-Gap Slot Scoring)

$$\text{Score}(S) = P_{\text{adjacent}} - P_{\text{micro\_gap}} + P_{\text{load\_balance}}$$

* **$P_{\text{adjacent}}$ (+100 điểm):** Giờ bắt đầu ca mới trùng khít với giờ kết thúc ca trước đó (cộng `buffer_minutes`) hoặc giờ kết thúc ca mới trùng khít với giờ bắt đầu ca kế tiếp của nhân sự $S$.

* **$P_{\text{micro\_gap}}$ (-80 điểm):** Khoảng trống sinh ra giữa ca mới và ca liền kề lớn hơn `0 phút` nhưng nhỏ hơn thời lượng của công việc ngắn nhất trong `task_library`.

* **$P_{\text{load\_balance}}$ (+0 đến +30 điểm):** Tỷ lệ nghịch với tổng số giờ nhân sự $S$ đã được xếp lịch trong tuần đó.

### 5.3. Thuật toán Cấp phát Kho Link One Zoom

1. Kiểm tra tổng số sự kiện đang diễn ra trong khoảng $[t_{\text{start}}, t_{\text{end}}]$. Nếu $\text{Count} \ge \text{MAX\_CONCURRENT\_ZOOM}$ $\rightarrow$ Khóa khung giờ.

2. Lọc các link trong `zoom_pool` có `capacity_tier` phù hợp (`100` cho 1:1 và Group nhỏ; `300`/`500` cho sự kiện lớn) và trống lịch trong khoảng $[t_{\text{start}} - 10\text{p}, t_{\text{end}} + 10\text{p}]$.

3. Áp dụng nguyên tắc **Bin-Packing**: Ưu tiên chọn link Zoom vừa kết thúc một ca trước đó gần nhất.

## 6. YÊU CẦU PHI CHỨC NĂNG (NON-FUNCTIONAL REQUIREMENTS)

1. **Chống đặt trùng (Concurrency Control):** Sử dụng Distributed Lock (Redis) kết hợp Transaction mức cô lập `SERIALIZABLE` / `SELECT FOR UPDATE` tại bước chốt giỏ lịch trọn gói.

2. **Độ trễ đồng bộ Google Calendar:** Webhook nhận thay đổi lịch cá nhân của nhân sự xử lý trong `< 5 giây`.

3. **Bảo mật thông tin:** Mã hóa `google_refresh_token` và `host_key` của phòng One Zoom trong cơ sở dữ liệu; chỉ giải mã và hiển thị `host_key` cho đúng giảng viên phụ trách buổi học đó.