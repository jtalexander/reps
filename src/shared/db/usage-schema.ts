/**
 * How long each player spent where. One row per visit to a player page: it
 * is created when the page opens and its seconds grow while the page stays
 * in front of the player. Shared by every RepWon product (studying in
 * Install, scout cards and film in Breakdown).
 */
import { foreignKey, index, integer, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { players, teams } from "./tables";

export const ACTIVITY_KINDS = ["home", "lesson", "study_set", "practice", "quiz", "plays", "scout", "film", "ask", "media", "messages", "prospect"] as const;
export type ActivityKind = (typeof ACTIVITY_KINDS)[number];

export const playerActivity = pgTable(
  "player_activity",
  {
    /** made by the page when it opens, so one visit is one row */
    id: uuid().primaryKey(),
    teamId: uuid()
      .notNull()
      .references(() => teams.id, { onDelete: "cascade" }),
    playerId: uuid().notNull(),
    kind: text().$type<ActivityKind>().notNull(),
    /** what was open: a study set, a topic, a quiz, a film (empty when the page is not about one thing) */
    ref: text().notNull().default(""),
    /** time the player was doing something: touching, typing, scrolling or watching a video */
    seconds: integer().notNull().default(0),
    /** time the page stayed open after two minutes with no sign of the player (not counted in `seconds`) */
    idleSeconds: integer().notNull().default(0),
    startedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    lastAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("player_activity_team_time").on(t.teamId, t.startedAt),
    index("player_activity_player").on(t.playerId, t.startedAt),
    foreignKey({ name: "player_activity_player_id_same_team", columns: [t.playerId, t.teamId], foreignColumns: [players.id, players.teamId] }).onDelete("cascade"),
  ],
);
