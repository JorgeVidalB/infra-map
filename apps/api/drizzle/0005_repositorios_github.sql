CREATE TABLE "github_offer" (
	"workspace_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"github_id" bigint NOT NULL,
	"installation_id" bigint NOT NULL,
	"full_name" text NOT NULL,
	"private" boolean NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	CONSTRAINT "github_offer_pkey" PRIMARY KEY("workspace_id","user_id","github_id"),
	CONSTRAINT "github_offer_ids_positive" CHECK ("github_offer"."github_id" > 0 and "github_offer"."installation_id" > 0),
	CONSTRAINT "github_offer_full_name_format" CHECK ("github_offer"."full_name" ~ '^[A-Za-z0-9_-]{1,100}/[A-Za-z0-9._-]{1,100}$')
);
--> statement-breakpoint
ALTER TABLE "github_offer" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "github_repository" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"github_id" bigint NOT NULL,
	"installation_id" bigint NOT NULL,
	"full_name" text NOT NULL,
	"connected_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "github_repository_workspace_id_project_id_key" UNIQUE("workspace_id","project_id"),
	CONSTRAINT "github_repository_workspace_id_github_id_key" UNIQUE("workspace_id","github_id"),
	CONSTRAINT "github_repository_ids_positive" CHECK ("github_repository"."github_id" > 0 and "github_repository"."installation_id" > 0),
	CONSTRAINT "github_repository_full_name_format" CHECK ("github_repository"."full_name" ~ '^[A-Za-z0-9_-]{1,100}/[A-Za-z0-9._-]{1,100}$')
);
--> statement-breakpoint
ALTER TABLE "github_repository" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "github_offer" ADD CONSTRAINT "github_offer_membership_fk" FOREIGN KEY ("workspace_id","user_id") REFERENCES "public"."membership"("workspace_id","user_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "github_repository" ADD CONSTRAINT "github_repository_connected_by_app_user_id_fk" FOREIGN KEY ("connected_by") REFERENCES "public"."app_user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "github_repository" ADD CONSTRAINT "github_repository_project_fk" FOREIGN KEY ("workspace_id","project_id") REFERENCES "public"."project"("workspace_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "github_offer_expires_at_idx" ON "github_offer" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "github_repository_connected_by_idx" ON "github_repository" USING btree ("connected_by");--> statement-breakpoint
CREATE POLICY "github_offer_current" ON "github_offer" AS PERMISSIVE FOR ALL TO public USING (("github_offer"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid and "github_offer"."user_id" = nullif(current_setting('app.user_id', true), '')::uuid) or "github_offer"."expires_at" <= now()) WITH CHECK ("github_offer"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid and "github_offer"."user_id" = nullif(current_setting('app.user_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "github_repository_workspace" ON "github_repository" AS PERMISSIVE FOR ALL TO public USING ("github_repository"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid);