-- Link default tasks from task_library to master_events (GROUP_RECURRING & COHORT_EVENT)
ALTER TABLE "master_events" ADD COLUMN "task_ids" JSONB;

UPDATE "master_events"
SET "task_ids" = '["task_review"]'
WHERE "id" = 'evt_group_weekly_1' AND ("task_ids" IS NULL OR "task_ids" = '');

UPDATE "master_events"
SET "task_ids" = '["task_diagnostic","task_review"]'
WHERE "id" = 'evt_cohort_pro_1' AND ("task_ids" IS NULL OR "task_ids" = '');
