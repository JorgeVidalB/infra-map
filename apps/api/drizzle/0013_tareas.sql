CREATE TABLE "project_task" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"title" text NOT NULL,
	"detail" text DEFAULT '' NOT NULL,
	"priority" text DEFAULT 'normal' NOT NULL,
	"state" text DEFAULT 'pending' NOT NULL,
	"pieces" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"rule_id" text,
	"assignee_id" uuid,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "project_task_kind_valid" CHECK ("project_task"."kind" in ('request', 'problem')),
	CONSTRAINT "project_task_priority_valid" CHECK ("project_task"."priority" in ('high', 'normal', 'low')),
	CONSTRAINT "project_task_state_valid" CHECK ("project_task"."state" in ('pending', 'doing', 'review', 'done', 'discarded')),
	CONSTRAINT "project_task_title_length" CHECK (char_length("project_task"."title") between 1 and 200),
	CONSTRAINT "project_task_detail_length" CHECK (char_length("project_task"."detail") <= 5000),
	CONSTRAINT "project_task_rule_only_problem" CHECK ("project_task"."rule_id" is null or "project_task"."kind" = 'problem'),
	CONSTRAINT "project_task_rule_id_length" CHECK (char_length("project_task"."rule_id") between 1 and 200),
	CONSTRAINT "project_task_pieces_size" CHECK (jsonb_typeof("project_task"."pieces") = 'array' and pg_column_size("project_task"."pieces") <= 65536)
);
--> statement-breakpoint
ALTER TABLE "project_task" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "project_task" ADD CONSTRAINT "project_task_assignee_id_app_user_id_fk" FOREIGN KEY ("assignee_id") REFERENCES "public"."app_user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_task" ADD CONSTRAINT "project_task_created_by_app_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."app_user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_task" ADD CONSTRAINT "project_task_project_fk" FOREIGN KEY ("workspace_id","project_id") REFERENCES "public"."project"("workspace_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "project_task_open_rule_key" ON "project_task" USING btree ("workspace_id","project_id","rule_id") WHERE "project_task"."state" not in ('done', 'discarded');--> statement-breakpoint
CREATE INDEX "project_task_project_created_idx" ON "project_task" USING btree ("workspace_id","project_id","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "project_task_assignee_id_idx" ON "project_task" USING btree ("assignee_id");--> statement-breakpoint
CREATE INDEX "project_task_created_by_idx" ON "project_task" USING btree ("created_by");--> statement-breakpoint
CREATE POLICY "project_task_workspace" ON "project_task" AS PERMISSIVE FOR ALL TO public USING ("project_task"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid);