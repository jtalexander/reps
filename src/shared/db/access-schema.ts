/**
 * What each school has bought, and each team's changes to the standard role
 * permissions. Shared by every RepWon product.
 */
import { boolean, date, pgTable, primaryKey, text, timestamp, uuid } from "drizzle-orm/pg-core";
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
