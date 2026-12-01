/**
 * Prospect's tables: player profiles for recruiters, development plans and
 * workouts, outside trainers' access, highlight links and camps.
 *
 * Like every team-owned table: a NOT NULL team_id, and a row can only point
 * at a player, plan or workout of the same team (enforced by Postgres, as in
 * drizzle/0014_team_guard.sql). Deleting a player deletes everything here
 * about them.
 *
 * Players are minors. Nothing in these tables is public unless the profile is
 * published, the group it belongs to is switched on, and a parent or guardian
 * has consented (src/prospect/publish.ts is the one place that decides).
 * No contact details, date of birth or home address is stored here at all.
 */
import { boolean, date, foreignKey, index, integer, jsonb, pgTable, real, text, timestamp, unique, uuid } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { players, teams, users } from "../../shared/db/tables";

const id = () => uuid().primaryKey().defaultRandom();
const createdAt = () => timestamp({ withTimezone: true }).notNull().defaultNow();
const updatedAt = () =>
  timestamp({ withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date());
const team = () =>
  uuid()
    .notNull()
    .references(() => teams.id, { onDelete: "cascade" });

/** A plan's line: what to do and how much. The exercise is a name; a metric links it to a measurable. */
export interface PlanItem {
  exercise: string;
  metricId: string | null;
  sets: number | null;
  reps: number | null;
  /** what to aim for, as the coach wrote it: "225 lb", "under 4.8" */
  target: string;
}

/** The team's Prospect page: its public address and the school's colors. */
export const prospectSettings = pgTable("prospect_settings", {
  teamId: uuid()
    .primaryKey()
    .references(() => teams.id, { onDelete: "cascade" }),
  /** the public address: /p/<slug> */
  slug: text().notNull().unique(),
  /** the program's name as recruiters should read it */
  schoolName: text().notNull().default(""),
  /** which preset the measurables started from; nothing else depends on it */
  sport: text().notNull().default("football"),
  colorPrimary: text().notNull().default("#1d3557"),
  colorSecondary: text().notNull().default("#e1b235"),
  /** the team's public players page exists at all (off until a coach turns it on) */
  publicOn: boolean().notNull().default(false),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

/**
 * What the team measures. Data, not constants: a team starts from its sport's
 * preset and can rename, add or retire measurables.
 */
export const prospectMetrics = pgTable(
  "prospect_metrics",
  {
    id: id(),
    teamId: team(),
    key: text().notNull(),
    label: text().notNull(),
    unit: text().notNull().default(""),
    /** which part of a development plan it belongs to; trainers are granted one or both */
    category: text().$type<"strength" | "speed">().notNull(),
    /** whether a bigger or a smaller number is the improvement */
    better: text().$type<"higher" | "lower">().notNull().default("higher"),
    sort: integer().notNull().default(0),
    archived: boolean().notNull().default(false),
    createdAt: createdAt(),
  },
  (t) => [unique("prospect_metrics_team_key").on(t.teamId, t.key), unique("prospect_metrics_id_team_unique").on(t.id, t.teamId)],
);

/** One per player: what a recruiter would read, and what is switched on. */
export const prospectProfiles = pgTable(
  "prospect_profiles",
  {
    playerId: uuid().primaryKey(),
    teamId: team(),
    /** the unguessable part of the profile's public address */
    token: text().notNull().unique(),
    /** the name shown to recruiters; the roster keeps first name and last initial */
    displayName: text().notNull().default(""),
    gradYear: integer(),
    heightIn: integer(),
    weightLb: integer(),
    /** a short note from the staff: "Three-year starter, team captain" */
    bio: text().notNull().default(""),
    /** the profile is public at all (needs a guardian's consent) */
    published: boolean().notNull().default(false),
    /** each group has its own switch; all off until a coach turns them on */
    showMeasurables: boolean().notNull().default(false),
    showGrades: boolean().notNull().default(false),
    showHighlights: boolean().notNull().default(false),
    /** which measurables appear when measurables are shown (metric ids) */
    publishedMetricIds: jsonb().$type<string[]>().notNull().default(sql`'[]'::jsonb`),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("prospect_profiles_team").on(t.teamId), foreignKey({ name: "prospect_profiles_player_same_team", columns: [t.playerId, t.teamId], foreignColumns: [players.id, players.teamId] }).onDelete("cascade")],
);

/**
 * A parent or guardian's consent to publish a player's profile. Rows are
 * kept: asking, giving and withdrawing are all part of the record.
 */
export const prospectConsents = pgTable(
  "prospect_consents",
  {
    id: id(),
    teamId: team(),
    playerId: uuid().notNull(),
    /** "guardian_link": the guardian gave it themselves through the link; "recorded_by_staff": a coach holds a signed form */
    method: text().$type<"guardian_link" | "recorded_by_staff">().notNull(),
    /** the secret in the guardian's link (null for consent recorded by staff) */
    token: text().unique(),
    guardianName: text().notNull().default(""),
    /** the coach who asked for it or recorded it */
    requestedBy: uuid().references(() => users.id, { onDelete: "set null" }),
    requestedByName: text().notNull().default(""),
    requestedAt: createdAt(),
    grantedAt: timestamp({ withTimezone: true }),
    revokedAt: timestamp({ withTimezone: true }),
    /** who withdrew it: "guardian" or a coach's name */
    revokedBy: text(),
  },
  (t) => [index("prospect_consents_player").on(t.teamId, t.playerId), foreignKey({ name: "prospect_consents_player_same_team", columns: [t.playerId, t.teamId], foreignColumns: [players.id, players.teamId] }).onDelete("cascade")],
);

/** A strength or speed plan the staff wrote for one player. */
export const prospectPlans = pgTable(
  "prospect_plans",
  {
    id: id(),
    teamId: team(),
    playerId: uuid().notNull(),
    kind: text().$type<"strength" | "speed">().notNull(),
    name: text().notNull(),
    notes: text().notNull().default(""),
    items: jsonb().$type<PlanItem[]>().notNull().default(sql`'[]'::jsonb`),
    startsOn: date(),
    endsOn: date(),
    active: boolean().notNull().default(true),
    createdBy: uuid().references(() => users.id, { onDelete: "set null" }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("prospect_plans_player").on(t.teamId, t.playerId), unique("prospect_plans_id_team_unique").on(t.id, t.teamId), foreignKey({ name: "prospect_plans_player_same_team", columns: [t.playerId, t.teamId], foreignColumns: [players.id, players.teamId] }).onDelete("cascade")],
);

/** One training session, logged by the player, a coach or a trainer. */
export const prospectWorkouts = pgTable(
  "prospect_workouts",
  {
    id: id(),
    teamId: team(),
    playerId: uuid().notNull(),
    planId: uuid(),
    kind: text().$type<"strength" | "speed">().notNull(),
    performedOn: date().notNull(),
    notes: text().notNull().default(""),
    loggedByRole: text().$type<"player" | "staff" | "trainer">().notNull(),
    loggedBy: uuid().references(() => users.id, { onDelete: "set null" }),
    loggedByName: text().notNull().default(""),
    createdAt: createdAt(),
  },
  (t) => [
    index("prospect_workouts_player").on(t.teamId, t.playerId, t.performedOn),
    unique("prospect_workouts_id_team_unique").on(t.id, t.teamId),
    foreignKey({ name: "prospect_workouts_player_same_team", columns: [t.playerId, t.teamId], foreignColumns: [players.id, players.teamId] }).onDelete("cascade"),
    foreignKey({ name: "prospect_workouts_plan_same_team", columns: [t.planId, t.teamId], foreignColumns: [prospectPlans.id, prospectPlans.teamId] }).onDelete("set null"),
  ],
);

/** One exercise's result in a workout. A result tied to a metric is a measurable. */
export const prospectResults = pgTable(
  "prospect_results",
  {
    id: id(),
    teamId: team(),
    playerId: uuid().notNull(),
    workoutId: uuid().notNull(),
    metricId: uuid(),
    exercise: text().notNull(),
    value: real(),
    unit: text().notNull().default(""),
    sets: integer(),
    reps: integer(),
    /** copied from the workout so a measurable carries who reported it */
    source: text().$type<"player" | "staff" | "trainer">().notNull(),
    performedOn: date().notNull(),
    /** third-party verification: a trainer with that right saw the number themselves */
    verifiedBy: uuid().references(() => users.id, { onDelete: "set null" }),
    verifiedByName: text(),
    verifiedByOrg: text(),
    verifiedAt: timestamp({ withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [
    index("prospect_results_player").on(t.teamId, t.playerId, t.performedOn),
    index("prospect_results_workout").on(t.workoutId),
    foreignKey({ name: "prospect_results_player_same_team", columns: [t.playerId, t.teamId], foreignColumns: [players.id, players.teamId] }).onDelete("cascade"),
    foreignKey({ name: "prospect_results_workout_same_team", columns: [t.workoutId, t.teamId], foreignColumns: [prospectWorkouts.id, prospectWorkouts.teamId] }).onDelete("cascade"),
    foreignKey({ name: "prospect_results_metric_same_team", columns: [t.metricId, t.teamId], foreignColumns: [prospectMetrics.id, prospectMetrics.teamId] }).onDelete("set null"),
  ],
);

/**
 * An outside trainer's access to one player's strength and/or speed data.
 * Trainers are never coaches: they see only the players and the kinds of
 * data named here, and only while the grant is live.
 */
export const prospectTrainerGrants = pgTable(
  "prospect_trainer_grants",
  {
    id: id(),
    teamId: team(),
    playerId: uuid().notNull(),
    /** the trainer's account, once they accept the invite */
    userId: uuid().references(() => users.id, { onDelete: "cascade" }),
    /** the secret in the invite link; cleared when accepted */
    inviteCode: text().unique(),
    trainerName: text().notNull(),
    organization: text().notNull().default(""),
    /** which data: "strength", "speed" or both */
    scopes: jsonb().$type<Array<"strength" | "speed">>().notNull().default(sql`'[]'::jsonb`),
    canLog: boolean().notNull().default(true),
    canVerify: boolean().notNull().default(false),
    grantedBy: uuid().references(() => users.id, { onDelete: "set null" }),
    /** last day of access (null = until revoked) */
    expiresOn: date(),
    acceptedAt: timestamp({ withTimezone: true }),
    revokedAt: timestamp({ withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [index("prospect_grants_player").on(t.teamId, t.playerId), index("prospect_grants_user").on(t.userId), foreignKey({ name: "prospect_grants_player_same_team", columns: [t.playerId, t.teamId], foreignColumns: [players.id, players.teamId] }).onDelete("cascade")],
);

/** A link to a highlight reel. Links only: nothing is fetched from the host. */
export const prospectHighlights = pgTable(
  "prospect_highlights",
  {
    id: id(),
    teamId: team(),
    playerId: uuid().notNull(),
    title: text().notNull(),
    url: text().notNull(),
    sort: integer().notNull().default(0),
    createdAt: createdAt(),
  },
  (t) => [index("prospect_highlights_player").on(t.teamId, t.playerId), foreignKey({ name: "prospect_highlights_player_same_team", columns: [t.playerId, t.teamId], foreignColumns: [players.id, players.teamId] }).onDelete("cascade")],
);

/** A camp on the team's list, for players planning their offseason. */
export const prospectCamps = pgTable(
  "prospect_camps",
  {
    id: id(),
    teamId: team(),
    name: text().notNull(),
    host: text().notNull().default(""),
    startsOn: date().notNull(),
    endsOn: date(),
    location: text().notNull().default(""),
    registrationUrl: text().notNull().default(""),
    notes: text().notNull().default(""),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("prospect_camps_team").on(t.teamId, t.startsOn)],
);
