-- Migration 0005: Bảng nhật ký gửi nhắc lịch đa tầng (FR-12 & SRS v1.1 nhắc xác nhận hoàn thành quá 2h)
CREATE TABLE IF NOT EXISTS "reminder_logs" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "booked_session_id" TEXT NOT NULL,
  "reminder_type" TEXT NOT NULL,
  "channel" TEXT NOT NULL,
  "recipient" TEXT NOT NULL,
  "window_key" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'SENT',
  "error_message" TEXT,
  "payload_summary" TEXT,
  "sent_at_utc" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "reminder_logs_booked_session_id_fkey"
    FOREIGN KEY ("booked_session_id") REFERENCES "booked_sessions" ("id")
    ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "reminder_logs_unique_window_key"
  ON "reminder_logs" ("booked_session_id", "reminder_type", "channel", "recipient", "window_key");

CREATE INDEX IF NOT EXISTS "reminder_logs_type_sent_idx"
  ON "reminder_logs" ("reminder_type", "sent_at_utc");

CREATE INDEX IF NOT EXISTS "reminder_logs_session_idx"
  ON "reminder_logs" ("booked_session_id");
