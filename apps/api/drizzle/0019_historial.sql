ALTER TABLE "analysis_run" ADD COLUMN "analyzer_version" text;--> statement-breakpoint
ALTER TABLE "analysis_run" ADD COLUMN "nodes_added" integer;--> statement-breakpoint
ALTER TABLE "analysis_run" ADD COLUMN "nodes_removed" integer;--> statement-breakpoint
ALTER TABLE "analysis_run" ADD COLUMN "nodes_changed" integer;--> statement-breakpoint
ALTER TABLE "analysis_run" ADD COLUMN "edges_added" integer;--> statement-breakpoint
ALTER TABLE "analysis_run" ADD COLUMN "edges_removed" integer;--> statement-breakpoint
ALTER TABLE "analysis_run" ADD COLUMN "problems_added" integer;--> statement-breakpoint
ALTER TABLE "analysis_run" ADD COLUMN "problems_removed" integer;--> statement-breakpoint
ALTER TABLE "analysis_run" ADD CONSTRAINT "analysis_run_changes_complete" CHECK (num_nulls("analysis_run"."nodes_added", "analysis_run"."nodes_removed", "analysis_run"."nodes_changed", "analysis_run"."edges_added", "analysis_run"."edges_removed", "analysis_run"."problems_added", "analysis_run"."problems_removed") in (0, 7));--> statement-breakpoint
ALTER TABLE "analysis_run" ADD CONSTRAINT "analysis_run_changes_positive" CHECK (least("analysis_run"."nodes_added", "analysis_run"."nodes_removed", "analysis_run"."nodes_changed", "analysis_run"."edges_added", "analysis_run"."edges_removed", "analysis_run"."problems_added", "analysis_run"."problems_removed") >= 0);--> statement-breakpoint
ALTER TABLE "analysis_run" ADD CONSTRAINT "analysis_run_analyzer_version_size" CHECK (length("analysis_run"."analyzer_version") <= 200);