CREATE TABLE "handover_step" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"step" text NOT NULL,
	"account" text DEFAULT '' NOT NULL,
	"state" text DEFAULT 'pending' NOT NULL,
	"note" text DEFAULT '' NOT NULL,
	"closed_by" uuid,
	"closed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "handover_step_key" UNIQUE("workspace_id","project_id","step","account"),
	CONSTRAINT "handover_step_step_valid" CHECK ("handover_step"."step" in ('before', 'code', 'keys', 'access', 'protection', 'map', 'account')),
	CONSTRAINT "handover_step_state_valid" CHECK ("handover_step"."state" in ('pending', 'done', 'skipped')),
	CONSTRAINT "handover_step_account_only" CHECK (("handover_step"."step" = 'account') = ("handover_step"."account" <> '')),
	CONSTRAINT "handover_step_account_length" CHECK (char_length("handover_step"."account") <= 200),
	CONSTRAINT "handover_step_note_length" CHECK (char_length("handover_step"."note") <= 500),
	CONSTRAINT "handover_step_closed_at" CHECK (("handover_step"."state" = 'pending') = ("handover_step"."closed_at" is null))
);
--> statement-breakpoint
ALTER TABLE "handover_step" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "handover_step" ADD CONSTRAINT "handover_step_closed_by_app_user_id_fk" FOREIGN KEY ("closed_by") REFERENCES "public"."app_user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "handover_step" ADD CONSTRAINT "handover_step_project_fk" FOREIGN KEY ("workspace_id","project_id") REFERENCES "public"."project"("workspace_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "handover_step_closed_by_idx" ON "handover_step" USING btree ("closed_by");--> statement-breakpoint
CREATE POLICY "handover_step_workspace" ON "handover_step" AS PERMISSIVE FOR ALL TO public USING ("handover_step"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid);