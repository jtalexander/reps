CREATE TABLE "programs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
-- every existing roster spot is its own kid until a coach ticks them onto another team
ALTER TABLE "players" ADD COLUMN "person_id" uuid DEFAULT gen_random_uuid() NOT NULL;--> statement-breakpoint
ALTER TABLE "teams" ADD COLUMN "program_id" uuid;--> statement-breakpoint
-- every existing team becomes a program of one (same id and name), so nothing changes for it
INSERT INTO "programs" ("id", "name", "created_at") SELECT "id", "name", "created_at" FROM "teams";--> statement-breakpoint
UPDATE "teams" SET "program_id" = "id";--> statement-breakpoint
ALTER TABLE "teams" ALTER COLUMN "program_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "teams" ADD CONSTRAINT "teams_program_id_programs_id_fk" FOREIGN KEY ("program_id") REFERENCES "public"."programs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "players_person_idx" ON "players" USING btree ("person_id");--> statement-breakpoint
CREATE UNIQUE INDEX "players_team_person" ON "players" USING btree ("team_id","person_id");--> statement-breakpoint
CREATE INDEX "teams_program_idx" ON "teams" USING btree ("program_id");