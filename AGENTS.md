# AGENTS.md — Chuẩn lập trình bắt buộc cho AI Agent

> File này **luôn được nạp**. Nó chứa mọi thứ agent cần cho mọi task trong dự án **Hybrid Coaching & Training Orchestrator**.

---

## 1. Cấu hình dự án (người dùng điền; agent không tự đổi)

```yaml
project_mode: PRODUCTION        # PROTOTYPE | PRODUCTION
domain: "Điều phối Chương trình Đồng hành & Đặt lịch Đào tạo Lai (Hybrid Coaching & Training Orchestrator)"
handles_money: true             # phí dời lịch từ lượt thứ 3 (FR-10), suất giới hạn Zoom & Group
handles_personal_data: true     # email Google, lịch cá nhân nhân sự, google_refresh_token, Zoom host_key
expected_load: "100 người đồng thời"
stack: "TypeScript, Next.js 15 (App Router), Cloudflare D1 (SQLite + Prisma + @prisma/adapter-d1), Redis (ioredis / Upstash), Cloudflare Workers (OpenNext), Tailwind CSS"
code_language: en               # tên biến/hàm/file/bảng: luôn tiếng Anh
comment_language: vi            # chú thích & tài liệu
commands:
  install: "pnpm install"
  dev: "pnpm dev"
  lint: "pnpm typecheck"
  test: "pnpm test"
  test_one: "pnpm vitest run <path>"
  build: "pnpm build"
```

| Mức | PROTOTYPE | PRODUCTION |
|---|---|---|
| 🔴 BLOCKER | Áp dụng | Áp dụng. **Không được báo xong khi còn vi phạm** |
| 🟠 BẮT BUỘC | Ghi cảnh báo trong báo cáo | Tự động thực hiện |
| 🟢 KHUYẾN NGHỊ | Bỏ qua | Gợi ý trong báo cáo |

---

## 2. Bản đồ dự án (agent đọc ĐẦU TIÊN, cập nhật khi cấu trúc thay đổi)

| Cần tìm / cần đặt | Ở đâu |
|---|---|
| Đọc + validate biến môi trường (DUY NHẤT nơi đọc env) | `src/config/env.ts` |
| Xác thực & phân quyền RBAC đa vai trò (Edge Middleware) | `src/middleware.ts`, `src/lib/session.ts` |
| Scheduling Engine độc lập (5h/1.5h, Zero-Gap, Zoom Bin-Packing, Domino, Overtime) | `src/engine/` (`*.ts`, `__tests__/`) |
| Hạ tầng dùng chung (D1 DB, Lock, Crypto AES-256-GCM, Timezone, Google Calendar 2 chiều, Email Magic Link, Error/Pagination) | `src/lib/` |
| REST API Routes (Next.js App Router) | `src/app/api/` |
| Giao diện 4 vai trò (Login, Admin, Operator [cổng Học viên duy nhất], Trainer, Student Magic Link, Báo cáo GMT+7) | `src/app/` |
| Component UI dùng chung | `src/components/` |
| Schema CSDL D1/SQLite (UTC) & Migration SQL | `prisma/schema.prisma`, `prisma/seed.ts`, `migrations/` |
| Cấu hình Cloudflare Workers (3 môi trường `dev`/`test`/`production`) | `wrangler.jsonc`, `open-next.config.ts` |
| Tài liệu kiến trúc, thuật ngữ, SRS, ADR, hướng dẫn deploy | `docs/` (`ARCHITECTURE.md`, `GLOSSARY.md`, `SRS-v1.0.md`, `adr/`, `DEPLOY-GITHUB-CLOUDFLARE-NEON.md`) |

**Không bao giờ đọc/tìm trong:** `node_modules/`, `dist/`, `build/`, `.next/`, `.open-next/`, `.wrangler/`, `coverage/`, `pnpm-lock.yaml`.

### Ghi chú cho agent (bộ nhớ dự án)
- Database chính thức là **Cloudflare D1** (`@prisma/adapter-d1`, binding `env.DB` trong `wrangler.jsonc`); ở máy local dùng SQLite (`file:./dev.db`). Migration SQL đặt tại `migrations/0001_init_d1.sql`.
- Toàn bộ timestamp lưu chuẩn UTC; phân hệ Báo cáo cố định hiển thị & xuất CSV theo `Asia/Ho_Chi_Minh` (GMT+7).
- `host_key` phòng One Zoom và `google_refresh_token` luôn mã hóa AES-256-GCM; chỉ giải mã `host_key` cho đúng giảng viên phụ trách buổi học.
- Môi trường deploy chia 3 nhánh: `dev` (`lichhoc` — `https://lichhoc.agentisos.workers.dev`, DB `lichhoc-db-prod`), `test` (`hoctap-test`), `main` (`hoctap` — `https://hoctap.agentisos.workers.dev`, DB Production sạch `hoctap-db-prod`, admin chính `freedombuildersglobal@gmail.com`).
- Phiên học **không tự hoàn thành sau 24h**: bắt buộc xác nhận hoàn thành thủ công + ghi nhận Overtime (`evaluateOvertimeImpact`).

---

## 3. Thứ tự ưu tiên khi có xung đột

1. Bảo mật và toàn vẹn dữ liệu (🔴)
2. Yêu cầu rõ ràng của người dùng trong task hiện tại
3. `AGENTS.md` này, sau đó đến quy tắc trong `.agent/rules/` (nếu có)
4. Convention đang có trong codebase (không tự refactor hàng loạt ngoài phạm vi)
5. Sở thích của agent: không bao giờ là lý do để làm khác

---

## 4. Quy trình & Kỷ luật sống còn (🔴 BLOCKER)

- **Chống chạy lòng vòng**: không đọc lại file đã đọc, không lặp lệnh thất bại khi chưa sửa gì, thất bại 3 lần thì dừng báo cáo.
- **Kỷ luật code**: không sao chép logic, không dùng tên vô nghĩa, không để code chết/`console.log` gỡ lỗi, không hardcode secret, không nuốt lỗi (`catch {}` rỗng), giải phóng mọi tài nguyên/lock trên mọi nhánh (`try/finally`).
- **Hiệu năng & CSDL**: không gọi API ngoài trong transaction DB, không giữ lock khi làm I/O không cần thiết, không có N+1 query, mọi API danh sách đều có phân trang (`limit`/`offset` có trần tối đa).
- **An toàn**: không chạy lệnh phá hủy (`DROP`, `TRUNCATE`, `DELETE` không `WHERE`, `git push --force`, `git reset --hard`) khi chưa xác nhận; không ghi secret/token/PII vào log; không tắt bảo mật để chạy tạm.
- **Tài liệu bắt buộc**: thay đổi env → `.env.example` + `README.md`; đổi kiến trúc/tích hợp → `docs/ARCHITECTURE.md` + `docs/adr/`; đổi hành vi → `CHANGELOG.md`; thuật ngữ mới → `docs/GLOSSARY.md`.

---

## 5. Checklist tự review & Báo cáo cuối task

Trước khi báo xong, bắt buộc xác minh:
- [ ] Mọi env đọc qua `src/config/env.ts`; không hardcode secret ở production.
- [ ] Không có `catch {}` rỗng; lỗi có mã và ngữ cảnh, không lộ secret/PII.
- [ ] Mọi API danh sách có phân trang; mọi thao tác ghi đồng thời có lock/transaction.
- [ ] `pnpm test` và `pnpm typecheck` xanh 100%.
- [ ] Tài liệu (`ARCHITECTURE.md`, `GLOSSARY.md`, `CHANGELOG.md`, `ADR`) đã cập nhật tương ứng.
