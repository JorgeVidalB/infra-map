CREATE TABLE "invitation" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"email" text NOT NULL,
	"role" text NOT NULL,
	"token_hash" text NOT NULL,
	"invited_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"accepted_at" timestamp with time zone,
	CONSTRAINT "invitation_token_hash_key" UNIQUE("token_hash"),
	CONSTRAINT "invitation_email_format" CHECK (char_length("invitation"."email") <= 254 and "invitation"."email" = lower("invitation"."email") and "invitation"."email" ~ '^[^[:space:]@]+@[^[:space:]@]+$'),
	CONSTRAINT "invitation_role_valid" CHECK ("invitation"."role" in ('owner', 'editor', 'viewer')),
	CONSTRAINT "invitation_token_hash_format" CHECK ("invitation"."token_hash" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "invitation_expires_after_created" CHECK ("invitation"."expires_at" > "invitation"."created_at")
);
--> statement-breakpoint
ALTER TABLE "invitation" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "membership" (
	"workspace_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"role" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "membership_pkey" PRIMARY KEY("workspace_id","user_id"),
	CONSTRAINT "membership_role_valid" CHECK ("membership"."role" in ('owner', 'editor', 'viewer'))
);
--> statement-breakpoint
ALTER TABLE "membership" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "user_identity" (
	"provider" text NOT NULL,
	"subject" text NOT NULL,
	"user_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "user_identity_pkey" PRIMARY KEY("provider","subject"),
	CONSTRAINT "user_identity_provider_valid" CHECK ("user_identity"."provider" in ('workos')),
	CONSTRAINT "user_identity_subject_format" CHECK ("user_identity"."subject" ~ '^[A-Za-z0-9_-]{1,100}$')
);
--> statement-breakpoint
ALTER TABLE "user_identity" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "user_session" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"session_hash" text NOT NULL,
	"provider_session_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_used_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	CONSTRAINT "user_session_session_hash_key" UNIQUE("session_hash"),
	CONSTRAINT "user_session_session_hash_format" CHECK ("user_session"."session_hash" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "user_session_provider_session_id_format" CHECK ("user_session"."provider_session_id" ~ '^[A-Za-z0-9_-]{1,100}$'),
	CONSTRAINT "user_session_expires_after_created" CHECK ("user_session"."expires_at" > "user_session"."created_at")
);
--> statement-breakpoint
ALTER TABLE "user_session" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "analysis_run" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "api_token" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "app_user" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "project" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "repository" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "workspace" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "workspace" DROP CONSTRAINT "workspace_owner_id_app_user_id_fk";
--> statement-breakpoint
DROP INDEX "workspace_owner_id_idx";--> statement-breakpoint
-- Los usuarios anteriores son filas vacías que creó `admin bootstrap`: sin correo ni cuenta, nadie
-- puede entrar con ellos. Los workspaces se conservan; su dueño entra con una invitación (ADR-053).
DELETE FROM "app_user";--> statement-breakpoint
ALTER TABLE "app_user" ADD COLUMN "email" text NOT NULL;--> statement-breakpoint
ALTER TABLE "app_user" ADD COLUMN "name" text;--> statement-breakpoint
ALTER TABLE "invitation" ADD CONSTRAINT "invitation_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invitation" ADD CONSTRAINT "invitation_invited_by_app_user_id_fk" FOREIGN KEY ("invited_by") REFERENCES "public"."app_user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "membership" ADD CONSTRAINT "membership_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "membership" ADD CONSTRAINT "membership_user_id_app_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."app_user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_identity" ADD CONSTRAINT "user_identity_user_id_app_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."app_user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_session" ADD CONSTRAINT "user_session_user_id_app_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."app_user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "invitation_workspace_id_idx" ON "invitation" USING btree ("workspace_id");--> statement-breakpoint
CREATE INDEX "invitation_invited_by_idx" ON "invitation" USING btree ("invited_by");--> statement-breakpoint
CREATE INDEX "membership_user_id_idx" ON "membership" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "user_identity_user_id_idx" ON "user_identity" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "user_session_user_id_idx" ON "user_session" USING btree ("user_id");--> statement-breakpoint
ALTER TABLE "workspace" DROP COLUMN "owner_id";--> statement-breakpoint
ALTER TABLE "app_user" ADD CONSTRAINT "app_user_email_format" CHECK (char_length("app_user"."email") <= 254 and "app_user"."email" = lower("app_user"."email") and "app_user"."email" ~ '^[^[:space:]@]+@[^[:space:]@]+$');--> statement-breakpoint
ALTER TABLE "app_user" ADD CONSTRAINT "app_user_name_length" CHECK (char_length("app_user"."name") between 1 and 200);--> statement-breakpoint
CREATE POLICY "analysis_run_workspace" ON "analysis_run" AS PERMISSIVE FOR ALL TO public USING ("analysis_run"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "api_token_workspace" ON "api_token" AS PERMISSIVE FOR ALL TO public USING ("api_token"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "api_token_lookup" ON "api_token" AS PERMISSIVE FOR SELECT TO public USING ("api_token"."token_hash" = nullif(current_setting('app.secret_hash', true), ''));--> statement-breakpoint
CREATE POLICY "app_user_self" ON "app_user" AS PERMISSIVE FOR ALL TO public USING ("app_user"."id" = nullif(current_setting('app.user_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "app_user_members" ON "app_user" AS PERMISSIVE FOR SELECT TO public USING (exists (select 1 from "membership" m where m.user_id = "app_user"."id" and m.workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid));--> statement-breakpoint
CREATE POLICY "project_workspace" ON "project" AS PERMISSIVE FOR ALL TO public USING ("project"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "repository_workspace" ON "repository" AS PERMISSIVE FOR ALL TO public USING ("repository"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "workspace_current" ON "workspace" AS PERMISSIVE FOR ALL TO public USING ("workspace"."id" = nullif(current_setting('app.workspace_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "workspace_member" ON "workspace" AS PERMISSIVE FOR SELECT TO public USING (exists (select 1 from "membership" m where m.workspace_id = "workspace"."id" and m.user_id = nullif(current_setting('app.user_id', true), '')::uuid));--> statement-breakpoint
CREATE POLICY "invitation_workspace" ON "invitation" AS PERMISSIVE FOR ALL TO public USING ("invitation"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "invitation_lookup" ON "invitation" AS PERMISSIVE FOR SELECT TO public USING ("invitation"."token_hash" = nullif(current_setting('app.secret_hash', true), ''));--> statement-breakpoint
CREATE POLICY "membership_workspace" ON "membership" AS PERMISSIVE FOR ALL TO public USING ("membership"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "membership_self" ON "membership" AS PERMISSIVE FOR SELECT TO public USING ("membership"."user_id" = nullif(current_setting('app.user_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "user_identity_self" ON "user_identity" AS PERMISSIVE FOR ALL TO public USING ("user_identity"."user_id" = nullif(current_setting('app.user_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "user_identity_lookup" ON "user_identity" AS PERMISSIVE FOR SELECT TO public USING ("user_identity"."subject" = nullif(current_setting('app.identity_subject', true), ''));--> statement-breakpoint
CREATE POLICY "user_session_self" ON "user_session" AS PERMISSIVE FOR ALL TO public USING ("user_session"."user_id" = nullif(current_setting('app.user_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "user_session_lookup" ON "user_session" AS PERMISSIVE FOR SELECT TO public USING ("user_session"."session_hash" = nullif(current_setting('app.secret_hash', true), ''));