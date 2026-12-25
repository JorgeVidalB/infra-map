CREATE TABLE "repository_checks" (
	"workspace_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"allowed" boolean NOT NULL,
	"items" jsonb NOT NULL,
	"checked_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "repository_checks_pkey" PRIMARY KEY("workspace_id","project_id"),
	CONSTRAINT "repository_checks_items_size" CHECK (jsonb_typeof("repository_checks"."items") = 'array' and pg_column_size("repository_checks"."items") <= 16384)
);
--> statement-breakpoint
ALTER TABLE "repository_checks" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "repository_checks" ADD CONSTRAINT "repository_checks_repository_fk" FOREIGN KEY ("workspace_id","project_id") REFERENCES "public"."github_repository"("workspace_id","project_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE POLICY "repository_checks_workspace" ON "repository_checks" AS PERMISSIVE FOR ALL TO public USING ("repository_checks"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid);