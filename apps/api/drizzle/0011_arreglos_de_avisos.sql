CREATE TABLE "alert_fix" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"rule_id" text NOT NULL,
	"state" text DEFAULT 'preparing' NOT NULL,
	"error" text,
	"number" integer,
	"commit_sha" text NOT NULL,
	"files" jsonb NOT NULL,
	"secret_hash" text,
	"claimed_at" timestamp with time zone,
	"checks" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"checked_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "alert_fix_secret_hash_key" UNIQUE("secret_hash"),
	CONSTRAINT "alert_fix_rule_id_valid" CHECK ("alert_fix"."rule_id" in ('security/cookie-without-httponly', 'security/cookie-without-secure', 'security/django-insecure-cookie', 'security/tls-verification-disabled')),
	CONSTRAINT "alert_fix_state_valid" CHECK ("alert_fix"."state" in ('preparing', 'open', 'merged', 'closed', 'failed')),
	CONSTRAINT "alert_fix_error_valid" CHECK ("alert_fix"."error" in ('editing_disabled', 'github', 'nothing_to_fix', 'timeout', 'internal')),
	CONSTRAINT "alert_fix_error_present" CHECK (("alert_fix"."state" = 'failed') = ("alert_fix"."error" is not null)),
	CONSTRAINT "alert_fix_number_present" CHECK (("alert_fix"."state" in ('open', 'merged', 'closed')) = ("alert_fix"."number" is not null) and coalesce("alert_fix"."number", 1) > 0),
	CONSTRAINT "alert_fix_commit_sha_format" CHECK ("alert_fix"."commit_sha" ~ '^[0-9a-f]{40}([0-9a-f]{24})?$'),
	CONSTRAINT "alert_fix_secret_hash_format" CHECK ("alert_fix"."secret_hash" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "alert_fix_secret_only_preparing" CHECK ("alert_fix"."secret_hash" is null or "alert_fix"."state" = 'preparing'),
	CONSTRAINT "alert_fix_files_size" CHECK (jsonb_typeof("alert_fix"."files") = 'array' and pg_column_size("alert_fix"."files") <= 262144),
	CONSTRAINT "alert_fix_checks_size" CHECK (jsonb_typeof("alert_fix"."checks") = 'array' and pg_column_size("alert_fix"."checks") <= 16384)
);
--> statement-breakpoint
ALTER TABLE "alert_fix" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "alert_fix" ADD CONSTRAINT "alert_fix_created_by_app_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."app_user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "alert_fix" ADD CONSTRAINT "alert_fix_repository_fk" FOREIGN KEY ("workspace_id","project_id") REFERENCES "public"."github_repository"("workspace_id","project_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "alert_fix_unfinished_key" ON "alert_fix" USING btree ("workspace_id","project_id","rule_id") WHERE "alert_fix"."state" in ('preparing', 'open');--> statement-breakpoint
CREATE INDEX "alert_fix_project_created_idx" ON "alert_fix" USING btree ("workspace_id","project_id","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "alert_fix_created_by_idx" ON "alert_fix" USING btree ("created_by");--> statement-breakpoint
CREATE POLICY "alert_fix_workspace" ON "alert_fix" AS PERMISSIVE FOR ALL TO public USING ("alert_fix"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "alert_fix_queue_read" ON "alert_fix" AS PERMISSIVE FOR SELECT TO public USING (current_setting('app.queue', true) = 'on');--> statement-breakpoint
CREATE POLICY "alert_fix_queue_update" ON "alert_fix" AS PERMISSIVE FOR UPDATE TO public USING (current_setting('app.queue', true) = 'on');--> statement-breakpoint
CREATE POLICY "alert_fix_lookup" ON "alert_fix" AS PERMISSIVE FOR SELECT TO public USING ("alert_fix"."secret_hash" = nullif(current_setting('app.secret_hash', true), ''));