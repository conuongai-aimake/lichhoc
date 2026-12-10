import { z } from "zod";

const DEV_FALLBACK_ENCRYPTION_KEY =
  "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  NEXT_PUBLIC_APP_ENV: z.enum(["dev", "test", "production", ""]).default(""),
  NEXT_PUBLIC_APP_URL: z.string().url().default("http://localhost:3000"),
  DATABASE_URL: z.string().optional().default(""),
  DIRECT_URL: z.string().optional().default(""),
  REDIS_URL: z.string().optional().default(""),
  ENCRYPTION_KEY: z.string().optional().default(""),
  GOOGLE_CLIENT_ID: z.string().optional().default(""),
  GOOGLE_CLIENT_SECRET: z.string().optional().default(""),
  GOOGLE_WEBHOOK_SECRET: z.string().optional().default(""),
  GOOGLE_SHARED_CALENDAR_ID: z
    .string()
    .optional()
    .default("e3eea5b05b7f30b651f49c0c267326835bb5cec841429d24bfd1b4562483d882@group.calendar.google.com"),
  GOOGLE_SHARED_CALENDAR_NAME: z.string().optional().default("Freedom – Lịch chung"),
  GOOGLE_SHARED_CALENDAR_REFRESH_TOKEN: z.string().optional().default(""),
  GOOGLE_SERVICE_ACCOUNT_JSON: z.string().optional().default(""),
  REMINDER_EMAIL_WEBHOOK_URL: z.string().optional().default(""),
  REMINDER_ZALO_ZNS_WEBHOOK_URL: z.string().optional().default(""),
  REMINDER_TELEGRAM_WEBHOOK_URL: z.string().optional().default(""),
  TELEGRAM_BOT_TOKEN: z.string().optional().default(""),
  TELEGRAM_CHAT_ID: z.string().optional().default(""),
  CRON_SECRET: z.string().optional().default(""),
  RESEND_API_KEY: z.string().optional().default(""),
  EMAIL_FROM: z.string().optional().default("LichHoc Coaching <onboarding@resend.dev>"),
});

export type AppEnv = z.infer<typeof envSchema>;

/**
 * Nguồn duy nhất đọc và kiểm tra hợp lệ toàn bộ biến môi trường (AGENTS.md Mục 2).
 * Không bao giờ đọc trực tiếp process.env rải rác trong nghiệp vụ.
 */
export function loadEnv(raw: Record<string, string | undefined> = process.env): AppEnv {
  const parsed = envSchema.safeParse(raw);
  if (!parsed.success) {
    const details = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
    throw new Error(`ENV_INVALID: Biến môi trường không hợp lệ (${details})`);
  }
  return parsed.data;
}

/**
 * Lấy khóa mã hóa AES-256-GCM (32 bytes).
 * 🔴 BLOCKER: Ở môi trường production bắt buộc cấu hình ENCRYPTION_KEY >= 32 ký tự, cấm dùng khóa mặc định.
 */
export function getEncryptionKey(raw: Record<string, string | undefined> = process.env): string {
  const env = loadEnv(raw);
  const isProd = env.NODE_ENV === "production" || env.NEXT_PUBLIC_APP_ENV === "production";

  if (env.ENCRYPTION_KEY && env.ENCRYPTION_KEY.length >= 32) {
    return env.ENCRYPTION_KEY;
  }

  if (isProd) {
    throw new Error(
      "SECURITY_MISSING_ENCRYPTION_KEY: Bắt buộc khai báo ENCRYPTION_KEY (>= 32 ký tự) ở môi trường production."
    );
  }

  return DEV_FALLBACK_ENCRYPTION_KEY;
}
