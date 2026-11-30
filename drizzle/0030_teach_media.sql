CREATE TABLE "teach_media" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"team_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"purpose" text NOT NULL,
	"title" text NOT NULL,
	"caption" text DEFAULT '' NOT NULL,
	"topic_id" uuid,
	"content_type" text NOT NULL,
	"bytes" integer DEFAULT 0 NOT NULL,
	"parts" integer DEFAULT 0 NOT NULL,
	"status" text DEFAULT 'uploading' NOT NULL,
	"sort" integer DEFAULT 0 NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "answers" ADD COLUMN "score" real;--> statement-breakpoint
ALTER TABLE "teach_media" ADD CONSTRAINT "teach_media_team_id_teams_id_fk" FOREIGN KEY ("team_id") REFERENCES "public"."teams"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "teach_media" ADD CONSTRAINT "teach_media_topic_id_topics_id_fk" FOREIGN KEY ("topic_id") REFERENCES "public"."topics"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "teach_media" ADD CONSTRAINT "teach_media_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "teach_media_team" ON "teach_media" USING btree ("team_id","purpose");--> statement-breakpoint
CREATE INDEX "teach_media_topic" ON "teach_media" USING btree ("topic_id");--> statement-breakpoint
-- A picture or video can only be attached to a topic of its own team (as in 0014_team_guard).
ALTER TABLE "teach_media" ADD CONSTRAINT "teach_media_topic_id_same_team" FOREIGN KEY ("topic_id", "team_id") REFERENCES "topics" ("id", "team_id") ON DELETE CASCADE;
