ALTER TABLE "teach_media" ADD COLUMN "play_id" uuid;--> statement-breakpoint
ALTER TABLE "player_activity" ADD COLUMN "idle_seconds" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "teach_media" ADD CONSTRAINT "teach_media_play_id_plays_id_fk" FOREIGN KEY ("play_id") REFERENCES "public"."plays"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "teach_media_play" ON "teach_media" USING btree ("play_id");--> statement-breakpoint
-- A picture or video can only be attached to a play of its own team (as in 0014_team_guard).
ALTER TABLE "teach_media" ADD CONSTRAINT "teach_media_play_id_same_team" FOREIGN KEY ("play_id", "team_id") REFERENCES "plays" ("id", "team_id") ON DELETE CASCADE;
