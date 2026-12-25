CREATE TABLE "map_proposal" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"state" text DEFAULT 'creating' NOT NULL,
	"number" integer,
	"edits" jsonb NOT NULL,
	"checks" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"checked_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "map_proposal_state_valid" CHECK ("map_proposal"."state" in ('creating', 'open', 'merged', 'closed')),
	CONSTRAINT "map_proposal_number_present" CHECK (("map_proposal"."state" = 'creating') = ("map_proposal"."number" is null) and "map_proposal"."number" > 0),
	CONSTRAINT "map_proposal_edits_size" CHECK (jsonb_typeof("map_proposal"."edits") = 'array' and pg_column_size("map_proposal"."edits") <= 262144),
	CONSTRAINT "map_proposal_checks_size" CHECK (jsonb_typeof("map_proposal"."checks") = 'array' and pg_column_size("map_proposal"."checks") <= 16384)
);
--> statement-breakpoint
ALTER TABLE "map_proposal" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "github_repository" ADD COLUMN "editor_installation_id" bigint;--> statement-breakpoint
ALTER TABLE "map_proposal" ADD CONSTRAINT "map_proposal_created_by_app_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."app_user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "map_proposal" ADD CONSTRAINT "map_proposal_repository_fk" FOREIGN KEY ("workspace_id","project_id") REFERENCES "public"."github_repository"("workspace_id","project_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "map_proposal_unfinished_key" ON "map_proposal" USING btree ("workspace_id","project_id") WHERE "map_proposal"."state" in ('creating', 'open');--> statement-breakpoint
CREATE INDEX "map_proposal_project_created_idx" ON "map_proposal" USING btree ("workspace_id","project_id","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "map_proposal_created_by_idx" ON "map_proposal" USING btree ("created_by");--> statement-breakpoint
ALTER TABLE "github_repository" ADD CONSTRAINT "github_repository_editor_id_positive" CHECK ("github_repository"."editor_installation_id" > 0);--> statement-breakpoint
CREATE POLICY "map_proposal_workspace" ON "map_proposal" AS PERMISSIVE FOR ALL TO public USING ("map_proposal"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid);