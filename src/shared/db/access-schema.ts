/**
 * What each school has bought, and each team's changes to the standard role
 * permissions. Shared by every RepWon product.
 */
import { boolean, date, index, jsonb, pgTable, primaryKey, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { teams, users } from "./tables";

const updatedAt = () =>
  timestamp({ withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date());
const team = () =>
  uuid()
    .notNull()
    .references(() => teams.id, { onDelete: "cascade" });

/** One row per team and product once RepWon has set it; no row means the default (Install on, the rest off). */
export const teamProducts = pgTable(
  "team_products",
  {
    teamId: team(),
    product: text().$type<"install" | "breakdown" | "prospect">().notNull(),
    status: text().$type<"active" | "trial" | "off">().notNull().default("active"),
    /** how it was sold: the bundle, one module, or a pilot school */
    plan: text().$type<"bundle" | "module" | "pilot">(),
    startsOn: date(),
    /** last day of access (null = no end date) */
    endsOn: date(),
    note: text().notNull().default(""),
    updatedBy: uuid().references(() => users.id, { onDelete: "set null" }),
    updatedAt: updatedAt(),
  },
  (t) => [primaryKey({ columns: [t.teamId, t.product] })],
);

/** A head coach's change to what a role may do on his team. No row means the standard. */
export const teamRolePermissions = pgTable(
  "team_role_permissions",
  {
    teamId: team(),
    role: text().notNull(),
    permission: text().notNull(),
    allowed: boolean().notNull(),
    updatedBy: uuid().references(() => users.id, { onDelete: "set null" }),
    updatedAt: updatedAt(),
  },
  (t) => [primaryKey({ columns: [t.teamId, t.role, t.permission] })],
);

/**
 * Who did what, and when. Rows are only ever added: nothing in the app
 * changes or deletes one. The actor's name is copied in, so the record still
 * reads right after an account is removed.
 */
export const auditLog = pgTable(
  "audit_log",
  {
    id: uuid().primaryKey().defaultRandom(),
    teamId: team(),
    actorId: uuid().references(() => users.id, { onDelete: "set null" }),
    actorName: text().notNull(),
    /** what was done: "access.role_changed", "scout.play_saved", "install.approveAction" */
    action: text().notNull(),
    /** the particulars: who it was done to, what changed from and to */
    detail: jsonb().$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("audit_log_team_time").on(t.teamId, t.createdAt)],
);

/**
 * An admin's request to make someone else the head coach. It takes effect
 * only when a second person approves it: the head coach, another admin, or
 * RepWon. The person asking and the person named can't approve it.
 */
export const headCoachChanges = pgTable(
  "head_coach_changes",
  {
    id: uuid().primaryKey().defaultRandom(),
    teamId: team(),
    toUserId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    requestedBy: uuid()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    status: text().$type<"pending" | "approved" | "declined" | "cancelled">().notNull().default("pending"),
    decidedBy: uuid().references(() => users.id, { onDelete: "set null" }),
    decidedAt: timestamp({ withTimezone: true }),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("head_coach_changes_team").on(t.teamId, t.status)],
);
