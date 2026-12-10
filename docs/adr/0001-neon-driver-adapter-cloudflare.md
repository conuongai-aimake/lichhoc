# ADR-0001: Sử dụng `@prisma/adapter-neon` cho Prisma trên Cloudflare Workers

- **Ngày**: 2026-12-10
- **Trạng thái**: Accepted

## Bối cảnh
Ứng dụng chạy Next.js 15 App Router trên **Cloudflare Workers** thông qua `@opennextjs/cloudflare` (`workerd` edge runtime) và kết nối tới **Neon PostgreSQL**. Khi chạy Prisma Client mặc định trên edge runtime, Cloudflare Workers trả lỗi `PrismaClientValidationError` vì không thể sử dụng native binary query engine kết nối TCP trực tiếp.

## Quyết định
Sử dụng driver adapter chính thức `@prisma/adapter-neon` (đồng bộ phiên bản `6.19.3` với `@prisma/client`) cùng `@neondatabase/serverless` bên trong `src/lib/db.ts`.

## Hệ quả & Đánh đổi
- **Tích cực**: Chạy mượt mà trên cả Cloudflare Workers Edge Runtime lẫn Node.js local (`pnpm dev`), tận dụng giao thức HTTP/WebSocket serverless của Neon không bị tràn kết nối.
- **Lưu ý**: Cần giữ phiên bản `@prisma/adapter-neon` luôn khớp với `@prisma/client` khi nâng cấp Prisma.
