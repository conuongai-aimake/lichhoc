# Hướng Dẫn Tách 3 Môi Trường: DEV / TEST / PRODUCTION
**GitHub + Cloudflare Workers + Neon PostgreSQL**

---

## 1. Ma Trận Phân Tách 3 Môi Trường

| Thành phần | Môi trường **DEV** | Môi trường **TEST (QA)** | Môi trường **PRODUCTION** |
| :--- | :--- | :--- | :--- |
| **GitHub Branch** | `dev` | `test` | `main` |
| **GitHub Environment** | `dev` | `test` | `production` *(nên bật Required Reviewers)* |
| **Cloudflare Worker** | `hybrid-coaching-orchestrator-dev` | `hybrid-coaching-orchestrator-test` | `hybrid-coaching-orchestrator` |
| **Neon DB Branch** | `dev` (tạo từ `main`) | `test` (tạo từ `main`) | `main` (DB thật) |
| **File env mẫu** | `.env.dev.example` | `.env.test.example` | `.env.production.example` |
| **Badge trên Navbar** | `DEV` (vàng) | `TEST` (tím) | Ẩn (sạch cho khách hàng) |
| **Lệnh deploy tay** | `pnpm deploy:cf:dev` | `pnpm deploy:cf:test` | `pnpm deploy:cf:prod` |

---

## 2. Tạo 3 Nhánh Database trên Neon (Miễn phí)
1. Tạo 1 Project trên [neon.tech](https://neon.tech) (Region **Singapore `ap-southeast-1`**) — mặc định có nhánh **`main`** (dùng cho Production).
2. Vào mục **Branches → Create Branch**:
   - Tạo nhánh **`dev`** (từ `main`) → lấy `DATABASE_URL` (pooled) & `DIRECT_URL` (direct) cho môi trường DEV.
   - Tạo nhánh **`test`** (từ `main`) → lấy `DATABASE_URL` (pooled) & `DIRECT_URL` (direct) cho môi trường TEST.
3. Đẩy schema lên từng nhánh DB (khi đang dùng `.env` của môi trường tương ứng):
   ```powershell
   pnpm db:push
   pnpm db:seed   # chỉ chạy seed cho dev và test, KHÔNG chạy seed đè dữ liệu production!
   ```

---

## 3. Tạo 3 Nhánh Git & Thiết Lập GitHub Environments
1. Khởi tạo 3 nhánh `main`, `test`, `dev` và đẩy lên GitHub:
   ```powershell
   git add .
   git commit -m "chore: setup dev/test/production environments"
   git remote add origin https://github.com/<USERNAME>/<REPO_NAME>.git
   git push -u origin main

   git checkout -b test
   git push -u origin test

   git checkout -b dev
   git push -u origin dev
   ```
2. Vào **GitHub Repo → Settings → Environments**, tạo đúng 3 Environment: **`dev`**, **`test`**, **`production`**.
   - Trong mỗi Environment, thêm 4 Secrets riêng biệt:
     - `CLOUDFLARE_API_TOKEN`
     - `CLOUDFLARE_ACCOUNT_ID`
     - `DATABASE_URL` *(trỏ đúng nhánh Neon của môi trường đó)*
     - `DIRECT_URL` *(trỏ đúng nhánh Neon của môi trường đó)*
   - Riêng Environment **`production`**: bật **Required reviewers** để bắt buộc duyệt trước khi code đẩy lên Production.

---

## 4. Khai Báo Runtime Secrets trên Cloudflare Workers (theo từng `--env`)
Chạy 1 lần cho mỗi môi trường (dùng `ENCRYPTION_KEY` khác nhau cho từng môi trường):
```powershell
# DEV
pnpm exec wrangler secret put DATABASE_URL --env dev
pnpm exec wrangler secret put DIRECT_URL --env dev
pnpm exec wrangler secret put ENCRYPTION_KEY --env dev

# TEST
pnpm exec wrangler secret put DATABASE_URL --env test
pnpm exec wrangler secret put DIRECT_URL --env test
pnpm exec wrangler secret put ENCRYPTION_KEY --env test
pnpm exec wrangler secret put REDIS_URL --env test

# PRODUCTION
pnpm exec wrangler secret put DATABASE_URL --env production
pnpm exec wrangler secret put DIRECT_URL --env production
pnpm exec wrangler secret put ENCRYPTION_KEY --env production
pnpm exec wrangler secret put REDIS_URL --env production
```

## 5. Quy trình làm việc chuẩn (Git Flow rút gọn)
1. Code tính năng mới trên nhánh `dev` → Push lên `dev` → GitHub Actions tự test & deploy lên **`hybrid-coaching-orchestrator-dev`**.
2. Tạo Pull Request `dev` → `test` → Merge để QA/CSKH kiểm thử trên **`hybrid-coaching-orchestrator-test`** (dữ liệu hoàn toàn tách biệt với Dev & Production).
3. Tạo Pull Request `test` → `main` → Duyệt & Merge → Tự động deploy lên **Production (`hybrid-coaching-orchestrator`)**.
