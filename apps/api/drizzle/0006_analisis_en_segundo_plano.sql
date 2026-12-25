CREATE TABLE "analysis_job" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"state" text DEFAULT 'queued' NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"error" text,
	"unchanged" boolean DEFAULT false NOT NULL,
	"secret_hash" text,
	"commit_sha" text,
	"claimed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"run_after" timestamp with time zone DEFAULT now() NOT NULL,
	"lease_until" timestamp with time zone,
	"finished_at" timestamp with time zone,
	CONSTRAINT "analysis_job_secret_hash_key" UNIQUE("secret_hash"),
	CONSTRAINT "analysis_job_workspace_id_project_id_key" UNIQUE("workspace_id","project_id"),
	CONSTRAINT "analysis_job_state_valid" CHECK ("analysis_job"."state" in ('queued', 'running', 'done', 'failed')),
	CONSTRAINT "analysis_job_error_valid" CHECK ("analysis_job"."error" in ('no_access', 'empty', 'too_large', 'timeout', 'github', 'history_full', 'internal')),
	CONSTRAINT "analysis_job_error_present" CHECK (("analysis_job"."state" = 'failed') = ("analysis_job"."error" is not null)),
	CONSTRAINT "analysis_job_attempts_range" CHECK ("analysis_job"."attempts" between 0 and 100),
	CONSTRAINT "analysis_job_secret_hash_format" CHECK ("analysis_job"."secret_hash" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "analysis_job_commit_sha_format" CHECK ("analysis_job"."commit_sha" ~ '^[0-9a-f]{40}([0-9a-f]{24})?$'),
	CONSTRAINT "analysis_job_running_present" CHECK (("analysis_job"."state" = 'running') = ("analysis_job"."secret_hash" is not null) and ("analysis_job"."state" = 'running') = ("analysis_job"."lease_until" is not null)),
	CONSTRAINT "analysis_job_finished_present" CHECK (("analysis_job"."state" in ('done', 'failed')) = ("analysis_job"."finished_at" is not null))
);
--> statement-breakpoint
ALTER TABLE "analysis_job" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "analysis_run" ADD COLUMN "commit_sha" text;--> statement-breakpoint
ALTER TABLE "analysis_job" ADD CONSTRAINT "analysis_job_repository_fk" FOREIGN KEY ("workspace_id","project_id") REFERENCES "public"."github_repository"("workspace_id","project_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "analysis_job_state_run_after_idx" ON "analysis_job" USING btree ("state","run_after");--> statement-breakpoint
ALTER TABLE "analysis_run" ADD CONSTRAINT "analysis_run_commit_sha_format" CHECK ("analysis_run"."commit_sha" ~ '^[0-9a-f]{40}([0-9a-f]{24})?$');--> statement-breakpoint
CREATE POLICY "analysis_job_workspace" ON "analysis_job" AS PERMISSIVE FOR ALL TO public USING ("analysis_job"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "analysis_job_queue_read" ON "analysis_job" AS PERMISSIVE FOR SELECT TO public USING (current_setting('app.queue', true) = 'on');--> statement-breakpoint
CREATE POLICY "analysis_job_queue_update" ON "analysis_job" AS PERMISSIVE FOR UPDATE TO public USING (current_setting('app.queue', true) = 'on');--> statement-breakpoint
CREATE POLICY "analysis_job_lookup" ON "analysis_job" AS PERMISSIVE FOR SELECT TO public USING ("analysis_job"."secret_hash" = nullif(current_setting('app.secret_hash', true), ''));