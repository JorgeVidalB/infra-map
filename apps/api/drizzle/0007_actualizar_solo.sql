ALTER TABLE "analysis_job" ADD COLUMN "again" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "github_repository" ADD COLUMN "seen_commit_sha" text;--> statement-breakpoint
ALTER TABLE "github_repository" ADD CONSTRAINT "github_repository_seen_commit_sha_format" CHECK ("github_repository"."seen_commit_sha" ~ '^[0-9a-f]{40}([0-9a-f]{24})?$');--> statement-breakpoint
CREATE POLICY "github_repository_queue_read" ON "github_repository" AS PERMISSIVE FOR SELECT TO public USING (current_setting('app.queue', true) = 'on');