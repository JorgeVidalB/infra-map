CREATE TABLE "delivery" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"version" integer NOT NULL,
	"content" jsonb NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "delivery_project_version_key" UNIQUE("workspace_id","project_id","version"),
	CONSTRAINT "delivery_version_positive" CHECK ("delivery"."version" > 0),
	CONSTRAINT "delivery_content_size" CHECK (jsonb_typeof("delivery"."content") = 'object' and pg_column_size("delivery"."content") <= 1048576)
);
--> statement-breakpoint
ALTER TABLE "delivery" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "project" ADD COLUMN "last_delivery" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "delivery" ADD CONSTRAINT "delivery_created_by_app_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."app_user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "delivery" ADD CONSTRAINT "delivery_project_fk" FOREIGN KEY ("workspace_id","project_id") REFERENCES "public"."project"("workspace_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "delivery_created_by_idx" ON "delivery" USING btree ("created_by");--> statement-breakpoint
CREATE POLICY "delivery_workspace" ON "delivery" AS PERMISSIVE FOR ALL TO public USING ("delivery"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid);