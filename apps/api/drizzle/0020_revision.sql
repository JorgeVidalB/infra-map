CREATE TABLE "review_draft" (
	"workspace_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"revision" integer NOT NULL,
	"content" jsonb NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "review_draft_pk" PRIMARY KEY("workspace_id","project_id"),
	CONSTRAINT "review_draft_revision_positive" CHECK ("review_draft"."revision" > 0),
	CONSTRAINT "review_draft_content_size" CHECK (jsonb_typeof("review_draft"."content") = 'object' and pg_column_size("review_draft"."content") <= 2097152)
);
--> statement-breakpoint
ALTER TABLE "review_draft" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "review_report" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"version" integer NOT NULL,
	"content" jsonb NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "review_report_project_version_key" UNIQUE("workspace_id","project_id","version"),
	CONSTRAINT "review_report_version_positive" CHECK ("review_report"."version" > 0),
	CONSTRAINT "review_report_content_size" CHECK (jsonb_typeof("review_report"."content") = 'object' and pg_column_size("review_report"."content") <= 4194304)
);
--> statement-breakpoint
ALTER TABLE "review_report" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "project" ADD COLUMN "last_review" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "review_draft" ADD CONSTRAINT "review_draft_project_fk" FOREIGN KEY ("workspace_id","project_id") REFERENCES "public"."project"("workspace_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "review_report" ADD CONSTRAINT "review_report_created_by_app_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."app_user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "review_report" ADD CONSTRAINT "review_report_project_fk" FOREIGN KEY ("workspace_id","project_id") REFERENCES "public"."project"("workspace_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "review_report_created_by_idx" ON "review_report" USING btree ("created_by");--> statement-breakpoint
CREATE POLICY "review_draft_workspace" ON "review_draft" AS PERMISSIVE FOR ALL TO public USING ("review_draft"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "review_report_workspace" ON "review_report" AS PERMISSIVE FOR ALL TO public USING ("review_report"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid);