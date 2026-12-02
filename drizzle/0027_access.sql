CREATE TABLE "team_products" (
	"team_id" uuid NOT NULL,
	"product" text NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"plan" text,
	"starts_on" date,
	"ends_on" date,
	"note" text DEFAULT '' NOT NULL,
	"updated_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "team_products_team_id_product_pk" PRIMARY KEY("team_id","product")
);
--> statement-breakpoint
CREATE TABLE "team_role_permissions" (
	"team_id" uuid NOT NULL,
	"role" text NOT NULL,
	"permission" text NOT NULL,
	"allowed" boolean NOT NULL,
	"updated_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "team_role_permissions_team_id_role_permission_pk" PRIMARY KEY("team_id","role","permission")
);
--> statement-breakpoint
ALTER TABLE "team_products" ADD CONSTRAINT "team_products_team_id_teams_id_fk" FOREIGN KEY ("team_id") REFERENCES "public"."teams"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "team_products" ADD CONSTRAINT "team_products_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "team_role_permissions" ADD CONSTRAINT "team_role_permissions_team_id_teams_id_fk" FOREIGN KEY ("team_id") REFERENCES "public"."teams"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "team_role_permissions" ADD CONSTRAINT "team_role_permissions_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
-- Teams that exist today are pilot schools: record that they have both products, so nothing they use goes away.
INSERT INTO "team_products" ("team_id", "product", "status", "plan", "starts_on", "note") SELECT "id", 'install', 'active', 'pilot', current_date, 'On before products were tracked' FROM "teams";--> statement-breakpoint
INSERT INTO "team_products" ("team_id", "product", "status", "plan", "starts_on", "note") SELECT "id", 'breakdown', 'active', 'pilot', current_date, 'On before products were tracked' FROM "teams";
