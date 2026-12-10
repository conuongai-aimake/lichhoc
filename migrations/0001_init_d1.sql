-- CreateTable
CREATE TABLE "users" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "email" TEXT NOT NULL,
    "full_name" TEXT NOT NULL,
    "phone_zalo" TEXT NOT NULL DEFAULT '',
    "role" TEXT NOT NULL DEFAULT 'STUDENT',
    "permissions" JSONB,
    "booking_locked" BOOLEAN NOT NULL DEFAULT false,
    "fee_balance_vnd" INTEGER NOT NULL DEFAULT 0,
    "timezone" TEXT NOT NULL DEFAULT 'Asia/Ho_Chi_Minh',
    "google_refresh_token" TEXT,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "task_library" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "duration_minutes" INTEGER NOT NULL,
    "buffer_minutes" INTEGER NOT NULL DEFAULT 10,
    "required_skill_tags" JSONB,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "staff_profiles" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "user_id" TEXT NOT NULL,
    "capable_task_ids" JSONB,
    "weekly_working_hours" JSONB,
    "weekly_hours_quota" INTEGER NOT NULL DEFAULT 40,
    "mandatory_rest_blocks" JSONB,
    "external_busy_blocks" JSONB,
    "calendar_sync_channel_id" TEXT,
    "calendar_connection_status" TEXT NOT NULL DEFAULT 'CONNECTED',
    "updated_at" DATETIME NOT NULL,
    CONSTRAINT "staff_profiles_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "zoom_pool" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "label" TEXT NOT NULL,
    "meeting_url" TEXT NOT NULL,
    "meeting_id" TEXT NOT NULL,
    "passcode" TEXT NOT NULL,
    "host_key" TEXT NOT NULL,
    "capacity_tier" INTEGER NOT NULL DEFAULT 100,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "program_templates" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
    "tier" TEXT NOT NULL,
    "duration_preset" TEXT NOT NULL,
    "max_sessions_per_week" INTEGER NOT NULL DEFAULT 2,
    "min_hours_between_sessions" INTEGER NOT NULL DEFAULT 24,
    "free_reschedule_limit" INTEGER NOT NULL DEFAULT 2,
    "auto_cohort_tiers" JSONB,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "template_sessions" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "template_id" TEXT NOT NULL,
    "sequence_order" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "session_mode" TEXT NOT NULL,
    "task_ids" JSONB,
    "execution_type" TEXT NOT NULL DEFAULT 'SEQUENTIAL',
    CONSTRAINT "template_sessions_template_id_fkey" FOREIGN KEY ("template_id") REFERENCES "program_templates" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "master_events" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "title" TEXT NOT NULL,
    "event_type" TEXT NOT NULL,
    "allowed_tiers" JSONB,
    "start_time_utc" DATETIME NOT NULL,
    "end_time_utc" DATETIME NOT NULL,
    "trainer_ids" JSONB,
    "zoom_id" TEXT,
    "max_capacity" INTEGER NOT NULL DEFAULT 30,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL,
    CONSTRAINT "master_events_zoom_id_fkey" FOREIGN KEY ("zoom_id") REFERENCES "zoom_pool" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "enrollments" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "student_id" TEXT NOT NULL,
    "template_id" TEXT NOT NULL,
    "start_date" DATETIME NOT NULL,
    "end_date" DATETIME NOT NULL,
    "magic_token" TEXT NOT NULL,
    "reschedule_used_count" INTEGER NOT NULL DEFAULT 0,
    "paid_reschedule_approved" BOOLEAN NOT NULL DEFAULT false,
    "is_initial_booked" BOOLEAN NOT NULL DEFAULT false,
    "status" TEXT NOT NULL DEFAULT 'PENDING_BOOKING',
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL,
    CONSTRAINT "enrollments_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "users" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "enrollments_template_id_fkey" FOREIGN KEY ("template_id") REFERENCES "program_templates" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "booked_sessions" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "enrollment_id" TEXT NOT NULL,
    "master_event_id" TEXT,
    "sequence_order" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "session_mode" TEXT NOT NULL,
    "start_time_utc" DATETIME,
    "end_time_utc" DATETIME,
    "actual_end_time_utc" DATETIME,
    "planned_duration_minutes" INTEGER,
    "actual_duration_minutes" INTEGER,
    "overtime_minutes" INTEGER NOT NULL DEFAULT 0,
    "overtime_overlap_alert" BOOLEAN NOT NULL DEFAULT false,
    "completed_by_id" TEXT,
    "completed_at_utc" DATETIME,
    "zoom_id" TEXT,
    "attendance_status" TEXT NOT NULL DEFAULT 'PENDING',
    "rescheduled_from_id" TEXT,
    "student_calendar_event_id" TEXT,
    "trainer_calendar_event_id" TEXT,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL,
    CONSTRAINT "booked_sessions_enrollment_id_fkey" FOREIGN KEY ("enrollment_id") REFERENCES "enrollments" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "booked_sessions_master_event_id_fkey" FOREIGN KEY ("master_event_id") REFERENCES "master_events" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "booked_sessions_zoom_id_fkey" FOREIGN KEY ("zoom_id") REFERENCES "zoom_pool" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "booked_sessions_rescheduled_from_id_fkey" FOREIGN KEY ("rescheduled_from_id") REFERENCES "booked_sessions" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "session_task_assignments" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "booked_session_id" TEXT NOT NULL,
    "task_id" TEXT NOT NULL,
    "staff_id" TEXT NOT NULL,
    "start_time_utc" DATETIME NOT NULL,
    "end_time_utc" DATETIME NOT NULL,
    CONSTRAINT "session_task_assignments_booked_session_id_fkey" FOREIGN KEY ("booked_session_id") REFERENCES "booked_sessions" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "session_task_assignments_task_id_fkey" FOREIGN KEY ("task_id") REFERENCES "task_library" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "session_task_assignments_staff_id_fkey" FOREIGN KEY ("staff_id") REFERENCES "users" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "reschedule_logs" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "enrollment_id" TEXT NOT NULL,
    "actor_id" TEXT NOT NULL,
    "old_session_id" TEXT NOT NULL,
    "new_session_id" TEXT,
    "freed_start_utc" DATETIME NOT NULL,
    "freed_end_utc" DATETIME NOT NULL,
    "freed_staff_id" TEXT,
    "is_paid_reschedule" BOOLEAN NOT NULL DEFAULT false,
    "fee_amount" INTEGER NOT NULL DEFAULT 0,
    "reallocated_status" TEXT NOT NULL DEFAULT 'OPEN',
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "reschedule_logs_enrollment_id_fkey" FOREIGN KEY ("enrollment_id") REFERENCES "enrollments" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "reschedule_logs_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "users" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "reschedule_logs_old_session_id_fkey" FOREIGN KEY ("old_session_id") REFERENCES "booked_sessions" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "reschedule_logs_new_session_id_fkey" FOREIGN KEY ("new_session_id") REFERENCES "booked_sessions" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "reschedule_logs_freed_staff_id_fkey" FOREIGN KEY ("freed_staff_id") REFERENCES "users" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "system_settings" (
    "key" TEXT NOT NULL PRIMARY KEY,
    "value" TEXT NOT NULL,
    "updated_at" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "staff_schedule_events" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "staff_id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "source_module" TEXT NOT NULL DEFAULT 'OTHER_MODULE',
    "event_type" TEXT NOT NULL DEFAULT 'BLOCK_BOOKING',
    "blocks_booking" BOOLEAN NOT NULL DEFAULT true,
    "counts_toward_health_rule" BOOLEAN NOT NULL DEFAULT true,
    "start_time_utc" DATETIME NOT NULL,
    "end_time_utc" DATETIME NOT NULL,
    "external_ref_id" TEXT,
    "metadata" JSONB,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "created_by_id" TEXT,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL,
    CONSTRAINT "staff_schedule_events_staff_id_fkey" FOREIGN KEY ("staff_id") REFERENCES "users" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "audit_logs" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "actor_id" TEXT,
    "action" TEXT NOT NULL,
    "target_type" TEXT NOT NULL,
    "target_id" TEXT NOT NULL,
    "details" JSONB,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "audit_logs_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "users" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateIndex
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");

-- CreateIndex
CREATE UNIQUE INDEX "staff_profiles_user_id_key" ON "staff_profiles"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "template_sessions_template_id_sequence_order_key" ON "template_sessions"("template_id", "sequence_order");

-- CreateIndex
CREATE INDEX "master_events_start_time_utc_end_time_utc_idx" ON "master_events"("start_time_utc", "end_time_utc");

-- CreateIndex
CREATE UNIQUE INDEX "enrollments_magic_token_key" ON "enrollments"("magic_token");

-- CreateIndex
CREATE INDEX "booked_sessions_enrollment_id_sequence_order_idx" ON "booked_sessions"("enrollment_id", "sequence_order");

-- CreateIndex
CREATE INDEX "booked_sessions_start_time_utc_end_time_utc_idx" ON "booked_sessions"("start_time_utc", "end_time_utc");

-- CreateIndex
CREATE INDEX "session_task_assignments_staff_id_start_time_utc_end_time_utc_idx" ON "session_task_assignments"("staff_id", "start_time_utc", "end_time_utc");

-- CreateIndex
CREATE INDEX "reschedule_logs_freed_staff_id_freed_start_utc_freed_end_utc_idx" ON "reschedule_logs"("freed_staff_id", "freed_start_utc", "freed_end_utc");

-- CreateIndex
CREATE INDEX "staff_schedule_events_staff_id_start_time_utc_end_time_utc_idx" ON "staff_schedule_events"("staff_id", "start_time_utc", "end_time_utc");

-- CreateIndex
CREATE INDEX "staff_schedule_events_source_module_external_ref_id_idx" ON "staff_schedule_events"("source_module", "external_ref_id");

-- CreateIndex
CREATE INDEX "audit_logs_target_type_target_id_idx" ON "audit_logs"("target_type", "target_id");

-- CreateIndex
CREATE INDEX "audit_logs_created_at_idx" ON "audit_logs"("created_at");

