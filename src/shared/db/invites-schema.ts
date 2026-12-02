/**
 * Player invite links: one per roster spot, the only way a player makes an
 * account. Shared by every RepWon product. Relative imports on purpose:
 * drizzle-kit reads schema files without the "@/" alias.
 */
import { index, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { players, teams, users } from "./tables";

export const playerInvites = pgTable(
  "player_invites",
  {
    id: uuid().primaryKey().defaultRandom(),
    teamId: uuid()
      .notNull()
      .references(() => teams.id, { onDelete: "cascade" }),
    playerId: uuid()
      .notNull()
      .references(() => players.id, { onDelete: "cascade" }),
    /** the secret in the link (/i/<code>); coaches can copy it again, like coach and trainer invite codes */
    code: text().notNull().unique(),
    createdBy: uuid().references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp({ withTimezone: true }).notNull(),
    usedAt: timestamp({ withTimezone: true }),
    cancelledAt: timestamp({ withTimezone: true }),
  },
  (t) => [index("player_invites_player_idx").on(t.playerId), index("player_invites_team_idx").on(t.teamId)],
);
