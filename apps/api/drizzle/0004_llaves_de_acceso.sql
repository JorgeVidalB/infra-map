CREATE TABLE "passkey" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"name" text NOT NULL,
	"credential_id" text NOT NULL,
	"public_key" text NOT NULL,
	"counter" bigint NOT NULL,
	"transports" text[] NOT NULL,
	"backed_up" boolean NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_used_at" timestamp with time zone,
	CONSTRAINT "passkey_credential_id_key" UNIQUE("credential_id"),
	CONSTRAINT "passkey_name_length" CHECK (char_length("passkey"."name") between 1 and 100),
	CONSTRAINT "passkey_credential_id_format" CHECK ("passkey"."credential_id" ~ '^[A-Za-z0-9_-]+$'),
	CONSTRAINT "passkey_public_key_format" CHECK ("passkey"."public_key" ~ '^[A-Za-z0-9_-]+$'),
	CONSTRAINT "passkey_counter_range" CHECK ("passkey"."counter" between 0 and 4294967295)
);
--> statement-breakpoint
ALTER TABLE "passkey" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "passkey_challenge" (
	"challenge_hash" text PRIMARY KEY NOT NULL,
	"purpose" text NOT NULL,
	"user_id" uuid,
	"expires_at" timestamp with time zone NOT NULL,
	CONSTRAINT "passkey_challenge_hash_format" CHECK ("passkey_challenge"."challenge_hash" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "passkey_challenge_purpose_valid" CHECK ("passkey_challenge"."purpose" in ('login', 'signup', 'add')),
	CONSTRAINT "passkey_challenge_user_id_present" CHECK (("passkey_challenge"."purpose" = 'login') = ("passkey_challenge"."user_id" is null))
);
--> statement-breakpoint
ALTER TABLE "passkey_challenge" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "recovery_code" (
	"code_hash" text PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone,
	CONSTRAINT "recovery_code_hash_format" CHECK ("recovery_code"."code_hash" ~ '^[0-9a-f]{64}$')
);
--> statement-breakpoint
ALTER TABLE "recovery_code" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "user_identity" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
DROP POLICY "user_identity_self" ON "user_identity" CASCADE;--> statement-breakpoint
DROP POLICY "user_identity_lookup" ON "user_identity" CASCADE;--> statement-breakpoint
DROP TABLE "user_identity" CASCADE;--> statement-breakpoint
ALTER TABLE "user_session" DROP CONSTRAINT "user_session_provider_session_id_format";--> statement-breakpoint
ALTER TABLE "passkey" ADD CONSTRAINT "passkey_user_id_app_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."app_user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recovery_code" ADD CONSTRAINT "recovery_code_user_id_app_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."app_user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "passkey_user_id_idx" ON "passkey" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "passkey_challenge_expires_at_idx" ON "passkey_challenge" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "recovery_code_user_id_idx" ON "recovery_code" USING btree ("user_id");--> statement-breakpoint
ALTER TABLE "user_session" DROP COLUMN "provider_session_id";--> statement-breakpoint
CREATE POLICY "passkey_self" ON "passkey" AS PERMISSIVE FOR ALL TO public USING ("passkey"."user_id" = nullif(current_setting('app.user_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "passkey_lookup" ON "passkey" AS PERMISSIVE FOR SELECT TO public USING ("passkey"."credential_id" = nullif(current_setting('app.credential_id', true), ''));--> statement-breakpoint
CREATE POLICY "passkey_challenge_current" ON "passkey_challenge" AS PERMISSIVE FOR ALL TO public USING ("passkey_challenge"."challenge_hash" = nullif(current_setting('app.secret_hash', true), '') or "passkey_challenge"."expires_at" <= now()) WITH CHECK ("passkey_challenge"."challenge_hash" = nullif(current_setting('app.secret_hash', true), ''));--> statement-breakpoint
CREATE POLICY "recovery_code_self" ON "recovery_code" AS PERMISSIVE FOR ALL TO public USING ("recovery_code"."user_id" = nullif(current_setting('app.user_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "recovery_code_lookup" ON "recovery_code" AS PERMISSIVE FOR SELECT TO public USING ("recovery_code"."code_hash" = nullif(current_setting('app.secret_hash', true), ''));