ALTER TABLE "analysis_run" ADD COLUMN "light" text;--> statement-breakpoint
ALTER TABLE "analysis_run" ADD COLUMN "problem_count" integer;--> statement-breakpoint
ALTER TABLE "analysis_run" ADD COLUMN "urgent_count" integer;--> statement-breakpoint
ALTER TABLE "analysis_run" ADD CONSTRAINT "analysis_run_light_valid" CHECK ("analysis_run"."light" in ('red', 'amber', 'green', 'gray'));--> statement-breakpoint
ALTER TABLE "analysis_run" ADD CONSTRAINT "analysis_run_health_complete" CHECK (num_nulls("analysis_run"."light", "analysis_run"."problem_count", "analysis_run"."urgent_count") in (0, 3));--> statement-breakpoint
ALTER TABLE "analysis_run" ADD CONSTRAINT "analysis_run_problem_counts" CHECK ("analysis_run"."urgent_count" >= 0 and "analysis_run"."problem_count" >= "analysis_run"."urgent_count");