ALTER TABLE "team_coaches" ADD COLUMN "title" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "teams" ADD COLUMN "coach_invite_role" text DEFAULT 'coach' NOT NULL;