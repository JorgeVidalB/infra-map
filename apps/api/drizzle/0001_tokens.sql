CREATE TABLE "api_token" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"name" text NOT NULL,
	"token_hash" text NOT NULL,
	"scopes" text[] NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"revoked_at" timestamp with time zone,
	CONSTRAINT "api_token_token_hash_key" UNIQUE("token_hash"),
	CONSTRAINT "api_token_name_length" CHECK (char_length("api_token"."name") between 1 and 100),
	CONSTRAINT "api_token_token_hash_format" CHECK ("api_token"."token_hash" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "api_token_scopes_valid" CHECK (cardinality("api_token"."scopes") >= 1 and "api_token"."scopes" <@ array['read', 'write']::text[]),
	CONSTRAINT "api_token_expires_after_created" CHECK ("api_token"."expires_at" > "api_token"."created_at")
);
--> statement-breakpoint
ALTER TABLE "repository" DROP CONSTRAINT "repository_name_length";--> statement-breakpoint
ALTER TABLE "api_token" ADD CONSTRAINT "api_token_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "api_token_workspace_id_idx" ON "api_token" USING btree ("workspace_id");--> statement-breakpoint
ALTER TABLE "repository" ADD CONSTRAINT "repository_name_length" CHECK (char_length("repository"."name") between 1 and 200);