ALTER TABLE "app_user" ADD COLUMN "can_create_workspaces" boolean DEFAULT false NOT NULL;--> statement-breakpoint
-- Quien ya es dueño de un workspace conserva lo que podía pedir: crear más (ADR-065, C2).
UPDATE "app_user" SET "can_create_workspaces" = true WHERE "id" IN (SELECT "user_id" FROM "membership" WHERE "role" = 'owner');
