# TÀI LIỆU ĐẶC TẢ YÊU CẦU PHẦN MỀM (SRS)
**Tên hệ thống:** Hệ thống Điều phối Chương trình Đồng hành & Đặt lịch Đào tạo Lai (Hybrid Coaching & Training Orchestrator)  
**Phiên bản:** 1.0  
**Ngày ban hành:** 10/12/2026  

---

## 1. TỔNG QUAN HỆ THỐNG (SYSTEM OVERVIEW)

### 1.1. Mục tiêu & Phạm vi
Xây dựng nền tảng web quản trị và điều phối lịch đồng hành cho khách hàng theo mô hình kết hợp giữa **Coaching 1:1 linh hoạt**, **Group Coaching cố định theo tuần**, và **Sự kiện đào tạo định kỳ theo cấp độ gói** (ví dụ: *Cộng đồng*, *Pro*, *Elite*). Hệ thống tự động hóa việc ghép cặp nhân sự triển khai theo thuật toán chống phân mảnh thời gian, cấp phát tài nguyên phòng họp tĩnh từ nền tảng **One Zoom**, đồng bộ 2 chiều với **Google Calendar**, kiểm soát kỷ luật dời lịch và xuất báo cáo vận hành tập trung theo múi giờ **GMT+7**.

### 1.2. Phân quyền Người dùng (Actors)
1. **Quản trị viên hệ thống (Admin):** Cấu hình kho việc, quản lý kho link One Zoom, tạo bản mẫu gói (Program Template), điều phối nhân sự, cấu hình sự kiện định kỳ và xem toàn bộ báo cáo.
2. **Nhân viên Tư vấn / CSKH (Operator):** Tạo hồ sơ ghi danh khách hàng, gán gói chương trình, gửi Magic Link đặt lịch, xử lý ngoại lệ đổi lịch/thu phí và theo dõi tiến độ học viên.
3. **Giảng viên / Nhân sự triển khai (Trainer / Mentor):** Khai báo khung giờ nghỉ bắt buộc, đồng bộ lịch bận cá nhân từ Google Calendar, nhận lịch phân công tự động, xem Host Key phòng Zoom và thực hiện điểm danh thủ công sau buổi học.
4. **Học viên / Khách hàng (Student):** Đăng nhập qua Magic Link + Google OAuth, đặt trọn gói chuỗi các buổi học ngay từ đầu, tham gia lớp học qua link Zoom và thao tác dời lịch trong hạn mức cho phép.

---

## 2. KIẾN TRÚC DỮ LIỆU CỐT LÕI (DATABASE SCHEMA)

Hệ thống sử dụng cơ sở dữ liệu quan hệ (PostgreSQL). Toàn bộ trường thời gian (`TIMESTAMP`) bắt buộc lưu trữ ở chuẩn **UTC**.

| Tên Bảng | Các Trường Dữ Liệu Chính (Columns) | Khóa & Ràng Buộc (Constraints) |
| :--- | :--- | :--- |
| **`users`** | `id`, `email` (Google), `full_name`, `role` (`ADMIN`, `OPERATOR`, `STAFF`, `STUDENT`), `timezone`, `google_refresh_token`, `status` | `email` UNIQUE. |
| **`task_library`** | `id`, `name`, `description`, `duration_minutes`, `buffer_minutes`, `required_skill_tags` | Kho đầu việc tiêu chuẩn. |
| **`staff_profiles`** | `user_id`, `capable_task_ids` (JSONB), `weekly_working_hours` (JSONB), `mandatory_rest_blocks` (JSONB), `calendar_sync_channel_id` | Khai báo chuyên môn, giờ làm và giờ nghỉ cố định. |
| **`zoom_pool`** | `id`, `label`, `meeting_url`, `meeting_id`, `passcode`, `host_key`, `capacity_tier` (`100`, `300`, `500`), `status` | Kho link tĩnh từ nền tảng One Zoom. |
| **`program_templates`** | `id`, `name`, `tier` (`COMMUNITY`, `PRO`, `ELITE`), `duration_preset` (`4W`, `8W`, `3M`, `6M`, `12M`), `max_sessions_per_week`, `min_hours_between_sessions`, `free_reschedule_limit` (mặc định `2`), `auto_cohort_tiers` (JSONB) | Bản mẫu thiết kế gốc cho từng gói. |
| **`template_sessions`** | `id`, `template_id`, `sequence_order` (1..N), `title`, `session_mode` (`ONE_ON_ONE`, `GROUP_RECURRING`), `task_ids` (JSONB - danh sách việc nối tiếp), `execution_type` (`SEQUENTIAL`, `PARALLEL`) | Cấu trúc từng buổi trong bản mẫu gói. |
| **`master_events`** | `id`, `title`, `event_type` (`GROUP_RECURRING`, `COHORT_EVENT`), `allowed_tiers` (JSONB), `start_time_utc`, `end_time_utc`, `trainer_ids` (JSONB), `zoom_id`, `max_capacity` | Sự kiện cố định hàng tuần hoặc theo lịch chương trình. |
| **`enrollments`** | `id`, `student_id`, `template_id`, `start_date`, `end_date`, `magic_token`, `reschedule_used_count` (mặc định `0`), `is_initial_booked` (Boolean), `status` | Hồ sơ ghi danh cá nhân hóa của từng học viên. |
| **`booked_sessions`** | `id`, `enrollment_id`, `master_event_id` (Nullable), `sequence_order`, `title`, `session_mode`, `start_time_utc`, `end_time_utc`, `zoom_id`, `attendance_status` (`PENDING`, `COMPLETED`, `NO_SHOW`, `RESCHEDULED`), `rescheduled_from_id` | Chi tiết từng buổi học thực tế của học viên. |
| **`session_task_assignments`** | `id`, `booked_session_id`, `task_id`, `staff_id`, `start_time_utc`, `end_time_utc` | Chi tiết phân công từng đầu việc trong 1 buổi cho nhân sự. |
| **`reschedule_logs`** | `id`, `enrollment_id`, `actor_id`, `old_session_id`, `new_session_id`, `freed_start_utc`, `freed_end_utc`, `freed_staff_id`, `is_paid_reschedule`, `fee_amount`, `reallocated_status` | Nhật ký lịch hủy/dời làm trống thời gian nhân sự. |

---

## 3. ĐẶC TẢ CÁC PHÂN HỆ CHỨC NĂNG (FUNCTIONAL REQUIREMENTS)

### 3.1. Phân hệ Quản lý Kho việc, Nhân sự & One Zoom
* **FR-01 (Kho việc):** Admin tạo/sửa các hạng mục công việc với thời lượng cố định (phút) và thời gian đệm chuyển ca (`buffer_minutes`).
* **FR-02 (Hồ sơ Nhân sự & Giờ nghỉ bắt buộc):**
  * Nhân sự tự cấu hình khung giờ làm việc chuẩn trong tuần và **khung giờ bắt buộc được nghỉ** (ví dụ: nghỉ trưa 12h00–13h30, nghỉ tối thứ 4).
  * Nhân sự kết nối Google Calendar cá nhân. Hệ thống thiết lập Webhook lắng nghe mọi sự kiện có trạng thái `Busy` do nhân sự tự tạo để tự động khóa khung giờ tương ứng.
* **FR-03 (Quản lý Kho link One Zoom):**
  * Admin nhập danh sách link tĩnh từ One Zoom kèm `Meeting ID`, `Passcode`, `Host Key` và phân loại sức chứa (`<100`, `300`, `500`).
  * Cấu hình tham số hệ thống `MAX_CONCURRENT_ZOOM` (tổng số phòng Zoom tối đa được phép chạy đồng thời trên cùng tài khoản One Zoom tại một thời điểm).

### 3.2. Phân hệ Template Gói & Kích hoạt Khách hàng
* **FR-04 (Tạo Program Template):** Admin tạo gói với thời hạn cố định (`4 tuần`, `8 tuần`, `3 tháng`, `6 tháng`, `12 tháng`), mật độ buổi/tuần, chuỗi $N$ buổi (`Buổi 1` $\rightarrow$ `Buổi N`), danh sách việc trong từng buổi và quyền lợi tự động tham gia các sự kiện định kỳ (`Cộng đồng`, `Pro`, `Elite`).
* **FR-05 (Kích hoạt Hồ sơ Khách hàng):**
  * Khách hàng không tự đăng ký tài khoản. Operator tạo hồ sơ, nhập Email Google của khách, chọn Template gói và `Ngày bắt đầu (Start_Date)`.
  * Hệ thống tự động tính `Ngày kết thúc (End_Date = Start_Date + Thời hạn gói)`.
  * Hệ thống tự động nhân bản (Clone) danh sách buổi từ Template sang hồ sơ khách, tự động thêm email khách vào tất cả sự kiện định kỳ (`COHORT_EVENT`) thuộc quyền lợi gói diễn ra trong khoảng `[Start_Date, End_Date]`, và gửi **Magic Link** qua email cho khách.

### 3.3. Phân hệ Đặt lịch Trọn gói Ngay từ Đầu (Upfront Batch Booking)
* **FR-06 (Xác thực & Múi giờ):** Khách mở Magic Link, đăng nhập đúng Email Google đã đăng ký. Hệ thống nhận diện múi giờ trình duyệt của khách và hiển thị toàn bộ khung giờ trống theo múi giờ này.
* **FR-07 (Đặt lịch tuần tự trọn gói $N$ buổi):**
  * Học viên bắt buộc phải chọn lịch cho **đầy đủ $N$ buổi theo đúng thứ tự từ Buổi 1 đến Buổi $N$** ngay trong lần đặt đầu tiên mới được kích hoạt nút "Xác nhận toàn bộ lịch".
  * **Ràng buộc thứ tự & thời hạn:**
    * Thời gian bắt đầu của `Buổi k+1` phải lớn hơn thời gian kết thúc của `Buổi k` (cộng thêm khoảng cách tối thiểu giữa 2 buổi nếu gói có quy định).
    * Thời gian kết thúc của `Buổi N` không được vượt quá `End_Date` của gói.
    * Tổng số buổi trong cùng 1 tuần dương lịch không vượt quá `max_sessions_per_week`.
  * **Với buổi `GROUP_RECURRING`:** Hiển thị các ca cố định mở trong tuần đó (còn chỗ trống `< max_capacity`), học viên chọn 1 ca phù hợp.
  * **Với buổi `ONE_ON_ONE`:** Chạy thuật toán quét ma trận khả dụng (Mục 4) để hiển thị các khung giờ thỏa mãn đồng thời nhân sự và phòng Zoom.
  * **Giữ chỗ tạm thời (Cart Locking):** Khi học viên chọn từng buổi vào giỏ lịch, hệ thống khóa tạm nhân sự và link Zoom trong **15 phút** (Redis TTL) để tránh xung đột khi thao tác.

### 3.4. Phân hệ Dời lịch & Quy tắc Domino (Reschedule Engine)
* **FR-08 (Điều kiện dời lịch):**
  * Nút "Dời lịch" chỉ mở khi `Thời điểm hiện tại <= Giờ bắt đầu buổi học - 24 giờ`. Dưới 24 giờ, hệ thống khóa thao tác và hiển thị thông báo liên hệ CSKH.
* **FR-09 (Xử lý dời lịch dây chuyền - Cách 1):**
  * Khi học viên dời `Buổi k` sang một mốc thời gian mới:
    * Nếu mốc mới vẫn nằm trước `Buổi k+1` hiện tại: Chỉ cập nhật `Buổi k`.
    * Nếu mốc mới **vượt qua hoặc trùng** thời gian của `Buổi k+1`: Hệ thống bắt buộc học viên phải chọn lại lịch mới cho toàn bộ các buổi phía sau (`Buổi k+1`, `Buổi k+2`... đến `Buổi N`) theo đúng thứ tự tăng dần và đảm bảo `Buổi N` mới không vượt quá `End_Date` của gói.
* **FR-10 (Kiểm soát hạn mức & Thu phí):**
  * Mỗi hồ sơ ghi danh có `2 lượt đổi lịch miễn phí` (mỗi lần xác nhận dời lịch — kể cả dời dây chuyền — tính là 1 lượt).
  * Từ **lượt thứ 3 trở đi**, hệ thống hiển thị yêu cầu thanh toán phí đổi lịch (tích hợp QR thanh toán hoặc chờ Operator xác nhận đã thu phí) trước khi ghi nhận lịch mới.
  * Mọi thao tác dời/hủy đều ghi nhận vào bảng `reschedule_logs` để theo dõi khoảng thời gian nhân sự vừa bị làm trống.

### 3.5. Phân hệ Đồng bộ Google Calendar, Nhắc nhở & Điểm danh
* **FR-11 (Tạo & Cập nhật Sự kiện Google Calendar):**
  * Khi chốt lịch thành công, hệ thống gọi Google Calendar API tạo sự kiện trên lịch làm việc của nhân sự phụ trách và mời (Add Attendee) email Google của học viên.
  * **Phân tách nội dung & Nhắc nhở:**
    * Sự kiện phía **Học viên**: Hiển thị tên buổi học, Trainer, link One Zoom (kèm Passcode), múi giờ khách + giờ GMT+7. Cấu hình nhắc nhở Calendar: **120 phút (2 tiếng)** và **15 phút** trước giờ bắt đầu.
    * Sự kiện phía **Nhân sự/Trainer**: Hiển thị thêm danh sách hạng mục việc, hồ sơ học viên và **Host Key (6 số)** của phòng One Zoom. Cấu hình nhắc nhở Calendar: **10 phút** trước giờ bắt đầu.
* **FR-12 (Kênh nhắc nhở đa tầng):** Tích hợp Webhook gửi tin nhắn nhắc lịch qua Email / Zalo ZNS / Telegram trước 30 phút kèm nút bấm vào thẳng phòng Zoom.
* **FR-13 (Điểm danh thủ công):** Sau khi buổi học kết thúc, Trainer/Nhân sự bấm nút `[Hoàn thành]` hoặc `[Học viên Vắng mặt]` trên trang cá nhân (nếu sau 24 giờ chưa thao tác, hệ thống tự động chuyển sang `Hoàn thành` và gửi cảnh báo kiểm tra).

### 3.6. Phân hệ Báo cáo Quản trị (Cố định múi giờ GMT+7)
Toàn bộ giao diện báo cáo và file xuất Excel/CSV bắt buộc quy đổi và hiển thị theo duy nhất múi giờ **Việt Nam (Asia/Ho_Chi_Minh - GMT+7)**.
* **FR-14 (Báo cáo Giờ làm việc Nhân sự):** Lọc theo **Ngày / Tuần / Tháng** cho từng nhân sự; hiển thị tổng số buổi, tổng số giờ làm việc thực tế (tách riêng 1:1, Group, Sự kiện lớn), số lần chạm trần 5 tiếng/ngày và tỷ lệ lấp đầy quỹ giờ mở.
* **FR-15 (Báo cáo Tiến độ & Lịch học Học viên):** Tra cứu theo từng học viên; hiển thị toàn bộ danh sách $N$ buổi (giờ GMT+7, nội dung việc, nhân sự phụ trách, link Zoom, trạng thái điểm danh) và số lượt đổi lịch đã sử dụng (`x/2`).
* **FR-16 (Báo cáo Lịch hủy & Điều chỉnh gây Trống lịch):** Thống kê các khung giờ của nhân sự bị giải phóng do học viên dời/hủy lịch; theo dõi trạng thái khung giờ trống đó đã được khách hàng khác đặt bù vào hay chưa (`Đã lấp đầy` / `Còn trống`).

---

## 4. ĐẶC TẢ THUẬT TOÁN CỐT LÕI (CORE ALGORITHMS)

### 4.1. Thuật toán Kiểm tra Ràng buộc Sức khỏe Nhân sự (5h / 1.5h Rule)
Khi xét khả năng nhận một ca mới $[t_{\text{start}}, t_{\text{end}}]$ trong ngày $D$ cho nhân sự $S$:
1. Lấy toàn bộ các ca đã chốt của nhân sự $S$ trong ngày $D$, hợp nhất với ca đang xét $[t_{\text{start}}, t_{\text{end}}]$ và sắp xếp tăng dần theo thời gian bắt đầu.
2. Gom nhóm các ca thành các **Chuỗi làm việc liên tục (Work Streaks)**: Hai ca liên tiếp $C_i$ và $C_{i+1}$ được coi là thuộc cùng 1 chuỗi làm việc liên tục nếu khoảng cách nghỉ giữa chúng nhỏ hơn 90 phút:
   $$\text{Start}(C_{i+1}) - \text{End}(C_i) < 90\text{ phút}$$
3. Tính tổng thời lượng thực tế của từng chuỗi làm việc liên tục:
   $$\text{StreakDuration} = \sum (\text{End}(C_j) - \text{Start}(C_j))$$
4. **Điều kiện loại trừ:** Nếu tồn tại bất kỳ chuỗi nào có $\text{StreakDuration} > 300\text{ phút (5 tiếng)}$, khung giờ $[t_{\text{start}}, t_{\text{end}}]$ bị đánh dấu **Không hợp lệ** đối với nhân sự $S$.

### 4.2. Thuật toán Chấm điểm Khớp liền lịch (Zero-Gap Slot Scoring)
Với mỗi mốc thời gian $t_0$ khả dụng, hệ thống tìm các tổ hợp nhân sự đáp ứng được chuỗi đầu việc $[W_1, W_2, \dots, W_m]$ của buổi học (không trùng lịch bận, không vi phạm giờ nghỉ cố định, không vi phạm quy tắc 5h/1.5h) và chấm điểm ưu tiên cho từng nhân sự ứng viên $S$:

$$\text{Score}(S) = P_{\text{adjacent}} - P_{\text{micro\_gap}} + P_{\text{load\_balance}}$$

* **$P_{\text{adjacent}}$ (+100 điểm):** Cộng điểm tối đa nếu giờ bắt đầu ca mới trùng khít với giờ kết thúc ca trước đó (cộng `buffer_minutes`) hoặc giờ kết thúc ca mới trùng khít với giờ bắt đầu ca kế tiếp của nhân sự $S$.
* **$P_{\text{micro\_gap}}$ (-80 điểm):** Trừ điểm nặng nếu khoảng trống sinh ra giữa ca mới và ca liền kề lớn hơn `0 phút` nhưng nhỏ hơn thời lượng của công việc ngắn nhất trong `task_library` (ví dụ trống 20–30 phút không thể ghép thêm việc khác).
* **$P_{\text{load\_balance}}$ (+0 đến +30 điểm):** Cộng điểm tỷ lệ nghịch với tổng số giờ nhân sự $S$ đã được xếp lịch trong tuần đó để cân bằng tải giữa các nhân sự có cùng độ khớp liền lịch.

### 4.3. Thuật toán Cấp phát Kho Link One Zoom
Tại khung giờ $[t_{\text{start}}, t_{\text{end}}]$ của một buổi học:
1. Kiểm tra tổng số sự kiện đang diễn ra trong khoảng $[t_{\text{start}}, t_{\text{end}}]$. Nếu $\text{Count} \ge \text{MAX\_CONCURRENT\_ZOOM}$ $\rightarrow$ Khóa khung giờ.
2. Lọc các link trong `zoom_pool` có `capacity_tier` phù hợp (`100` cho 1:1 và Group nhỏ; `300`/`500` cho sự kiện lớn) và không bị trùng lịch trong khoảng $[t_{\text{start}} - 10\text{p}, t_{\text{end}} + 10\text{p}]$.
3. Áp dụng nguyên tắc **Bin-Packing (Gom phòng)**: Ưu tiên chọn link Zoom vừa kết thúc một ca trước đó gần nhất thay vì mở một link mới hoàn toàn.

---

## 5. YÊU CẦU PHI CHỨC NĂNG (NON-FUNCTIONAL REQUIREMENTS)

1. **Tính toàn vẹn dữ liệu & Chống đặt trùng (Concurrency Control):** Sử dụng cơ chế Distributed Lock (Redis) kết hợp Transaction mức cô lập `SERIALIZABLE` / `SELECT FOR UPDATE` tại bước chốt giỏ lịch trọn gói để đảm bảo 2 học viên không bao giờ đặt trùng cùng 1 nhân sự hoặc cùng 1 link One Zoom tại cùng một thời điểm.
2. **Độ trễ đồng bộ Google Calendar:** Webhook nhận thay đổi lịch cá nhân của nhân sự phải xử lý trong vòng `< 5 giây` kể từ lúc Google bắn tín hiệu.
3. **Bảo mật thông tin:** Mã hóa `google_refresh_token` và `host_key` của phòng One Zoom trong cơ sở dữ liệu; chỉ giải mã và hiển thị `host_key` cho đúng giảng viên phụ trách buổi học đó.
4. **Khả năng mở rộng:** Kiến trúc tách biệt giữa lớp xử lý thuật toán xếp lịch (Scheduling Engine) và lớp giao diện (Frontend), sẵn sàng cho phép mở rộng thêm kênh thông báo hoặc cổng thanh toán phí dời lịch trong tương lai.