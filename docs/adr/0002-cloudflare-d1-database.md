# ADR-0002: Chuyển đổi Cơ sở dữ liệu sang Cloudflare D1 Native (`@prisma/adapter-d1`)

- **Ngày**: 2026-12-10
- **Trạng thái**: Accepted (Thay thế ADR-0001)

## Bối cảnh
Dự án triển khai toàn bộ trên Cloudflare Workers (`lichhoc.conuongai.workers.dev`). Để hợp nhất hạ tầng về duy nhất Cloudflare, giảm độ trễ mạng tới DB ngoài và tận dụng gói miễn phí lớn của Cloudflare D1, người dùng yêu cầu chuyển cơ chế database về thẳng **Cloudflare D1**.

## Quyết định
1. Chuyển `prisma/schema.prisma` sang `provider = "sqlite"` tương thích hoàn toàn với **Cloudflare D1** (SQLite phân tán trên Cloudflare Edge) và SQLite local (`file:./dev.db`) khi phát triển trên máy cá nhân.
2. Sử dụng `@prisma/adapter-d1@6.19.3` lấy binding `env.DB` theo từng request qua `getCloudflareContext()` của `@opennextjs/cloudflare` trong `src/lib/db.ts`.
3. Lưu migration SQL chuẩn UTF-8 tại `migrations/0001_init_d1.sql` để áp dụng bằng `wrangler d1 migrations apply`.
4. Kiểm soát đồng thời (Concurrency Control) sử dụng Distributed Lock (`src/lib/lock.ts`) kết hợp transaction nguyên tử của SQLite/D1.

## Hệ quả & Đánh đổi
- **Tích cực**: Độ trễ truy vấn siêu thấp trên cùng mạng Cloudflare, không cần quản lý mật khẩu/connection string ngoài ở runtime, hỗ trợ tách 3 D1 database độc lập (`lichhoc-db-dev`, `lichhoc-db-test`, `lichhoc-db-prod`).
- **Lưu ý**: Không dùng cú pháp đặc thù PostgreSQL (`@db.Timestamptz`, `isolationLevel: Serializable`, `@default("{}")` trên Json). Toàn bộ ngày giờ vẫn lưu chuẩn UTC ISO-8601.
