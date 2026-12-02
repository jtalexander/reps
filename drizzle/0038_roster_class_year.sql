ALTER TABLE "players" ADD COLUMN "class_year" integer;--> statement-breakpoint
-- Prospect kept a graduation year on its profiles; the roster owns it now.
UPDATE "players" SET "class_year" = pp."grad_year" FROM "prospect_profiles" pp WHERE pp."player_id" = "players"."id" AND pp."team_id" = "players"."team_id" AND pp."grad_year" IS NOT NULL AND "players"."class_year" IS NULL;
