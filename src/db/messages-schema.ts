/**
 * Messages between players and their coaches.
 *
 * Built for a team of minors, so there is no private line between one adult
 * and one player: every coach on the staff can read every thread, the head
 * coach and admins always can, and nothing is ever deleted. A removed message
 * is hidden from players but kept. Players cannot message each other except
 * in their position group's thread, which the coaches are in.
 */
import { sql } from "drizzle-orm";
import { boolean, foreignKey, index, pgTable, primaryKey, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { players, teams, users } from "./schema";

const id = () => uuid().primaryKey().defaultRandom();
const createdAt = () => timestamp({ withTimezone: true }).notNull().defaultNow();
const team = () =>
  uuid()
    .notNull()
    .references(() => teams.id, { onDelete: "cascade" });

export const messageThreads = pgTable(
  "message_threads",
  {
    id: id(),
    teamId: team(),
    /** a player's question to the staff, or a position group's running thread */
    kind: text().$type<"question" | "position">().notNull(),
    /** the position group: whose thread it is, or the asker's group when he asked */
    positionGroup: text().notNull().default(""),
    /** the player who asked (question threads) */
    playerId: uuid(),
    /** who the question is for */
    toRole: text().$type<"position_coach" | "coordinator" | "head_coach">(),
    aboutKind: text().$type<"general" | "topic" | "play">().notNull().default("general"),
    aboutId: uuid(),
    /** the topic's or play's name when he asked, so the thread still reads right if it is renamed or removed */
    aboutLabel: text().notNull().default(""),
    subject: text().notNull(),
    status: text().$type<"open" | "answered">().notNull().default("open"),
    /** the asker ticked "let my teammates see this": teammates can read the question and the answers, never write in it */
    shared: boolean().notNull().default(false),
    createdAt: createdAt(),
    lastMessageAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("message_threads_team").on(t.teamId, t.lastMessageAt),
    uniqueIndex("message_threads_position").on(t.teamId, t.positionGroup).where(sql`kind = 'position'`),
    foreignKey({ name: "message_threads_player_id_same_team", columns: [t.playerId, t.teamId], foreignColumns: [players.id, players.teamId] }).onDelete("cascade"),
  ],
);

export const messages = pgTable(
  "messages",
  {
    id: id(),
    teamId: team(),
    threadId: uuid()
      .notNull()
      .references(() => messageThreads.id, { onDelete: "cascade" }),
    /** exactly one of these is the author */
    authorPlayerId: uuid().references(() => players.id, { onDelete: "set null" }),
    authorUserId: uuid().references(() => users.id, { onDelete: "set null" }),
    authorName: text().notNull(),
    fromCoach: boolean().notNull(),
    body: text().notNull(),
    /** hidden from players by a head coach or admin; the text is kept */
    removedAt: timestamp({ withTimezone: true }),
    removedBy: uuid().references(() => users.id, { onDelete: "set null" }),
    createdAt: createdAt(),
  },
  (t) => [index("messages_thread").on(t.threadId, t.createdAt), index("messages_team_player").on(t.teamId, t.authorPlayerId, t.createdAt)],
);

/** When each reader last opened a thread: "p:<player id>" or "u:<user id>". */
export const messageReads = pgTable(
  "message_reads",
  {
    teamId: team(),
    threadId: uuid()
      .notNull()
      .references(() => messageThreads.id, { onDelete: "cascade" }),
    reader: text().notNull(),
    readAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.threadId, t.reader] })],
);

/** The position groups each coach handles, so "ask my position coach" reaches the right person. */
export const coachPositions = pgTable(
  "coach_positions",
  {
    teamId: team(),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    positionGroup: text().notNull(),
  },
  (t) => [primaryKey({ columns: [t.teamId, t.userId, t.positionGroup] })],
);

/** Whether a team uses messages. No row means on. */
export const teamMessaging = pgTable("team_messaging", {
  teamId: uuid()
    .primaryKey()
    .references(() => teams.id, { onDelete: "cascade" }),
  enabled: boolean().notNull().default(true),
  updatedBy: uuid().references(() => users.id, { onDelete: "set null" }),
  updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
});

/** A coach's choice about email when a player writes to him. No row means yes. */
export const coachNotify = pgTable(
  "coach_notify",
  {
    teamId: team(),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    email: boolean().notNull().default(true),
  },
  (t) => [primaryKey({ columns: [t.teamId, t.userId] })],
);
