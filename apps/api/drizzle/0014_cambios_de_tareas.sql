ALTER TABLE "project_task" ADD COLUMN "pull_repository_id" bigint;--> statement-breakpoint
ALTER TABLE "project_task" ADD COLUMN "pull_number" integer;--> statement-breakpoint
ALTER TABLE "project_task" ADD COLUMN "pull_state" text;--> statement-breakpoint
ALTER TABLE "project_task" ADD COLUMN "pull_checked_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "project_task" ADD CONSTRAINT "project_task_pull_complete" CHECK (num_nulls("project_task"."pull_repository_id", "project_task"."pull_number", "project_task"."pull_state", "project_task"."pull_checked_at") in (0, 4));--> statement-breakpoint
ALTER TABLE "project_task" ADD CONSTRAINT "project_task_pull_ids_positive" CHECK ("project_task"."pull_repository_id" > 0 and "project_task"."pull_number" > 0);--> statement-breakpoint
ALTER TABLE "project_task" ADD CONSTRAINT "project_task_pull_state_valid" CHECK ("project_task"."pull_state" in ('open', 'merged', 'closed'));