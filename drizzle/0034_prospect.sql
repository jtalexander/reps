-- Prospect: profiles, consent, development plans, workouts, trainer access, highlights, camps.
-- Same-team links that clear on delete name the column to clear, so team_id (NOT NULL) is never nulled.
CREATE TABLE "prospect_camps" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"team_id" uuid NOT NULL,
	"name" text NOT NULL,
	"host" text DEFAULT '' NOT NULL,
	"starts_on" date NOT NULL,
	"ends_on" date,
	"location" text DEFAULT '' NOT NULL,
	"registration_url" text DEFAULT '' NOT NULL,
	"notes" text DEFAULT '' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "prospect_consents" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"team_id" uuid NOT NULL,
	"player_id" uuid NOT NULL,
	"method" text NOT NULL,
	"token" text,
	"guardian_name" text DEFAULT '' NOT NULL,
	"requested_by" uuid,
	"requested_by_name" text DEFAULT '' NOT NULL,
	"requested_at" timestamp with time zone DEFAULT now() NOT NULL,
	"granted_at" timestamp with time zone,
	"revoked_at" timestamp with time zone,
	"revoked_by" text,
	CONSTRAINT "prospect_consents_token_unique" UNIQUE("token")
);
--> statement-breakpoint
CREATE TABLE "prospect_highlights" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"team_id" uuid NOT NULL,
	"player_id" uuid NOT NULL,
	"title" text NOT NULL,
	"url" text NOT NULL,
	"sort" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "prospect_metrics" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"team_id" uuid NOT NULL,
	"key" text NOT NULL,
	"label" text NOT NULL,
	"unit" text DEFAULT '' NOT NULL,
	"category" text NOT NULL,
	"better" text DEFAULT 'higher' NOT NULL,
	"sort" integer DEFAULT 0 NOT NULL,
	"archived" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "prospect_metrics_team_key" UNIQUE("team_id","key"),
	CONSTRAINT "prospect_metrics_id_team_unique" UNIQUE("id","team_id")
);
--> statement-breakpoint
CREATE TABLE "prospect_plans" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"team_id" uuid NOT NULL,
	"player_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"name" text NOT NULL,
	"notes" text DEFAULT '' NOT NULL,
	"items" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"starts_on" date,
	"ends_on" date,
	"active" boolean DEFAULT true NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "prospect_plans_id_team_unique" UNIQUE("id","team_id")
);
--> statement-breakpoint
CREATE TABLE "prospect_profiles" (
	"player_id" uuid PRIMARY KEY NOT NULL,
	"team_id" uuid NOT NULL,
	"token" text NOT NULL,
	"display_name" text DEFAULT '' NOT NULL,
	"grad_year" integer,
	"height_in" integer,
	"weight_lb" integer,
	"bio" text DEFAULT '' NOT NULL,
	"published" boolean DEFAULT false NOT NULL,
	"show_measurables" boolean DEFAULT false NOT NULL,
	"show_grades" boolean DEFAULT false NOT NULL,
	"show_highlights" boolean DEFAULT false NOT NULL,
	"published_metric_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "prospect_profiles_token_unique" UNIQUE("token")
);
--> statement-breakpoint
CREATE TABLE "prospect_results" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"team_id" uuid NOT NULL,
	"player_id" uuid NOT NULL,
	"workout_id" uuid NOT NULL,
	"metric_id" uuid,
	"exercise" text NOT NULL,
	"value" real,
	"unit" text DEFAULT '' NOT NULL,
	"sets" integer,
	"reps" integer,
	"source" text NOT NULL,
	"performed_on" date NOT NULL,
	"verified_by" uuid,
	"verified_by_name" text,
	"verified_by_org" text,
	"verified_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "prospect_settings" (
	"team_id" uuid PRIMARY KEY NOT NULL,
	"slug" text NOT NULL,
	"school_name" text DEFAULT '' NOT NULL,
	"sport" text DEFAULT 'football' NOT NULL,
	"color_primary" text DEFAULT '#1d3557' NOT NULL,
	"color_secondary" text DEFAULT '#e1b235' NOT NULL,
	"public_on" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "prospect_settings_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
CREATE TABLE "prospect_trainer_grants" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"team_id" uuid NOT NULL,
	"player_id" uuid NOT NULL,
	"user_id" uuid,
	"invite_code" text,
	"trainer_name" text NOT NULL,
	"organization" text DEFAULT '' NOT NULL,
	"scopes" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"can_log" boolean DEFAULT true NOT NULL,
	"can_verify" boolean DEFAULT false NOT NULL,
	"granted_by" uuid,
	"expires_on" date,
	"accepted_at" timestamp with time zone,
	"revoked_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "prospect_trainer_grants_inviteCode_unique" UNIQUE("invite_code")
);
--> statement-breakpoint
CREATE TABLE "prospect_workouts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"team_id" uuid NOT NULL,
	"player_id" uuid NOT NULL,
	"plan_id" uuid,
	"kind" text NOT NULL,
	"performed_on" date NOT NULL,
	"notes" text DEFAULT '' NOT NULL,
	"logged_by_role" text NOT NULL,
	"logged_by" uuid,
	"logged_by_name" text DEFAULT '' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "prospect_workouts_id_team_unique" UNIQUE("id","team_id")
);
--> statement-breakpoint
ALTER TABLE "prospect_camps" ADD CONSTRAINT "prospect_camps_team_id_teams_id_fk" FOREIGN KEY ("team_id") REFERENCES "public"."teams"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prospect_consents" ADD CONSTRAINT "prospect_consents_team_id_teams_id_fk" FOREIGN KEY ("team_id") REFERENCES "public"."teams"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prospect_consents" ADD CONSTRAINT "prospect_consents_requested_by_users_id_fk" FOREIGN KEY ("requested_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prospect_consents" ADD CONSTRAINT "prospect_consents_player_same_team" FOREIGN KEY ("player_id","team_id") REFERENCES "public"."players"("id","team_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prospect_highlights" ADD CONSTRAINT "prospect_highlights_team_id_teams_id_fk" FOREIGN KEY ("team_id") REFERENCES "public"."teams"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prospect_highlights" ADD CONSTRAINT "prospect_highlights_player_same_team" FOREIGN KEY ("player_id","team_id") REFERENCES "public"."players"("id","team_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prospect_metrics" ADD CONSTRAINT "prospect_metrics_team_id_teams_id_fk" FOREIGN KEY ("team_id") REFERENCES "public"."teams"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prospect_plans" ADD CONSTRAINT "prospect_plans_team_id_teams_id_fk" FOREIGN KEY ("team_id") REFERENCES "public"."teams"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prospect_plans" ADD CONSTRAINT "prospect_plans_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prospect_plans" ADD CONSTRAINT "prospect_plans_player_same_team" FOREIGN KEY ("player_id","team_id") REFERENCES "public"."players"("id","team_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prospect_profiles" ADD CONSTRAINT "prospect_profiles_team_id_teams_id_fk" FOREIGN KEY ("team_id") REFERENCES "public"."teams"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prospect_profiles" ADD CONSTRAINT "prospect_profiles_player_same_team" FOREIGN KEY ("player_id","team_id") REFERENCES "public"."players"("id","team_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prospect_results" ADD CONSTRAINT "prospect_results_team_id_teams_id_fk" FOREIGN KEY ("team_id") REFERENCES "public"."teams"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prospect_results" ADD CONSTRAINT "prospect_results_verified_by_users_id_fk" FOREIGN KEY ("verified_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prospect_results" ADD CONSTRAINT "prospect_results_player_same_team" FOREIGN KEY ("player_id","team_id") REFERENCES "public"."players"("id","team_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prospect_results" ADD CONSTRAINT "prospect_results_workout_same_team" FOREIGN KEY ("workout_id","team_id") REFERENCES "public"."prospect_workouts"("id","team_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prospect_results" ADD CONSTRAINT "prospect_results_metric_same_team" FOREIGN KEY ("metric_id","team_id") REFERENCES "public"."prospect_metrics"("id","team_id") ON DELETE SET NULL ("metric_id") ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prospect_settings" ADD CONSTRAINT "prospect_settings_team_id_teams_id_fk" FOREIGN KEY ("team_id") REFERENCES "public"."teams"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prospect_trainer_grants" ADD CONSTRAINT "prospect_trainer_grants_team_id_teams_id_fk" FOREIGN KEY ("team_id") REFERENCES "public"."teams"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prospect_trainer_grants" ADD CONSTRAINT "prospect_trainer_grants_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prospect_trainer_grants" ADD CONSTRAINT "prospect_trainer_grants_granted_by_users_id_fk" FOREIGN KEY ("granted_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prospect_trainer_grants" ADD CONSTRAINT "prospect_grants_player_same_team" FOREIGN KEY ("player_id","team_id") REFERENCES "public"."players"("id","team_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prospect_workouts" ADD CONSTRAINT "prospect_workouts_team_id_teams_id_fk" FOREIGN KEY ("team_id") REFERENCES "public"."teams"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prospect_workouts" ADD CONSTRAINT "prospect_workouts_logged_by_users_id_fk" FOREIGN KEY ("logged_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prospect_workouts" ADD CONSTRAINT "prospect_workouts_player_same_team" FOREIGN KEY ("player_id","team_id") REFERENCES "public"."players"("id","team_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prospect_workouts" ADD CONSTRAINT "prospect_workouts_plan_same_team" FOREIGN KEY ("plan_id","team_id") REFERENCES "public"."prospect_plans"("id","team_id") ON DELETE SET NULL ("plan_id") ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "prospect_camps_team" ON "prospect_camps" USING btree ("team_id","starts_on");--> statement-breakpoint
CREATE INDEX "prospect_consents_player" ON "prospect_consents" USING btree ("team_id","player_id");--> statement-breakpoint
CREATE INDEX "prospect_highlights_player" ON "prospect_highlights" USING btree ("team_id","player_id");--> statement-breakpoint
CREATE INDEX "prospect_plans_player" ON "prospect_plans" USING btree ("team_id","player_id");--> statement-breakpoint
CREATE INDEX "prospect_profiles_team" ON "prospect_profiles" USING btree ("team_id");--> statement-breakpoint
CREATE INDEX "prospect_results_player" ON "prospect_results" USING btree ("team_id","player_id","performed_on");--> statement-breakpoint
CREATE INDEX "prospect_results_workout" ON "prospect_results" USING btree ("workout_id");--> statement-breakpoint
CREATE INDEX "prospect_grants_player" ON "prospect_trainer_grants" USING btree ("team_id","player_id");--> statement-breakpoint
CREATE INDEX "prospect_grants_user" ON "prospect_trainer_grants" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "prospect_workouts_player" ON "prospect_workouts" USING btree ("team_id","player_id","performed_on");