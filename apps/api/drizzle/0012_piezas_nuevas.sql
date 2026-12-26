CREATE TABLE "piece_proposal" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"template" text NOT NULL,
	"name" text NOT NULL,
	"folder" text NOT NULL,
	"state" text DEFAULT 'creating' NOT NULL,
	"number" integer,
	"checks" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"checked_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "piece_proposal_template_valid" CHECK ("piece_proposal"."template" in ('web-react', 'api-go', 'api-python')),
	CONSTRAINT "piece_proposal_state_valid" CHECK ("piece_proposal"."state" in ('creating', 'open', 'merged', 'closed')),
	CONSTRAINT "piece_proposal_name_length" CHECK (char_length("piece_proposal"."name") between 1 and 40),
	CONSTRAINT "piece_proposal_folder_length" CHECK (char_length("piece_proposal"."folder") <= 100),
	CONSTRAINT "piece_proposal_number_present" CHECK (("piece_proposal"."state" = 'creating') = ("piece_proposal"."number" is null) and coalesce("piece_proposal"."number", 1) > 0),
	CONSTRAINT "piece_proposal_checks_size" CHECK (jsonb_typeof("piece_proposal"."checks") = 'array' and pg_column_size("piece_proposal"."checks") <= 16384)
);
--> statement-breakpoint
ALTER TABLE "piece_proposal" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "piece_proposal" ADD CONSTRAINT "piece_proposal_created_by_app_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."app_user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "piece_proposal" ADD CONSTRAINT "piece_proposal_repository_fk" FOREIGN KEY ("workspace_id","project_id") REFERENCES "public"."github_repository"("workspace_id","project_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "piece_proposal_unfinished_key" ON "piece_proposal" USING btree ("workspace_id","project_id") WHERE "piece_proposal"."state" in ('creating', 'open');--> statement-breakpoint
CREATE INDEX "piece_proposal_project_created_idx" ON "piece_proposal" USING btree ("workspace_id","project_id","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "piece_proposal_created_by_idx" ON "piece_proposal" USING btree ("created_by");--> statement-breakpoint
CREATE POLICY "piece_proposal_workspace" ON "piece_proposal" AS PERMISSIVE FOR ALL TO public USING ("piece_proposal"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid);