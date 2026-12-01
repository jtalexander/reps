/**
 * Who can do what, and what a school has bought. Pure: no database.
 *
 * Roles come with standard permissions so a school is running the day it
 * signs up; a head coach can then change what each role may do on his team.
 * Every coach on a team can SEE everything in the products the school has.
 * Permissions are about changing things, printing, and managing people.
 * Players are never coaches: they only see what a coach sends them, and
 * they never print.
 */

export const PRODUCTS = ["install", "breakdown", "prospect"] as const;
export type Product = (typeof PRODUCTS)[number];
export const PRODUCT_LABEL: Record<Product, string> = { install: "Install", breakdown: "Breakdown", prospect: "Prospect" };
/** Products that exist only as a name so far. */
export const COMING_SOON: readonly Product[] = [];

export const PERMISSIONS = ["playbook.edit", "playbook.print", "results.view", "messages.reply", "scout.edit", "scout.print", "film.breakdown", "prospect.edit", "prospect.publish", "schedule.edit", "roster.manage", "team.manage"] as const;
export type Permission = (typeof PERMISSIONS)[number];

export const PERMISSION_INFO: Record<Permission, { label: string; product: Product | "shared" }> = {
  "playbook.edit": { label: "Change the playbook, installs, game plans and lessons", product: "install" },
  "playbook.print": { label: "Print the playbook, call sheets and wristbands", product: "install" },
  "results.view": { label: "See players' results", product: "install" },
  "messages.reply": { label: "Answer players' messages", product: "install" },
  "scout.edit": { label: "Build opponent playbooks and scout installs", product: "breakdown" },
  "scout.print": { label: "Print scout cards", product: "breakdown" },
  "film.breakdown": { label: "Break down film", product: "breakdown" },
  "prospect.edit": { label: "Change player profiles, development plans, workouts and camps", product: "prospect" },
  "prospect.publish": { label: "Publish profiles, record consent and give trainers access", product: "prospect" },
  "schedule.edit": { label: "Change the schedule", product: "shared" },
  "roster.manage": { label: "Add and remove players", product: "shared" },
  "team.manage": { label: "Team settings, coaches and roles", product: "shared" },
};

export const ROLES = ["owner", "admin", "coordinator", "coach", "viewer"] as const;
export type Role = (typeof ROLES)[number];
export const ROLE_LABEL: Record<Role, string> = { owner: "Head coach", admin: "Admin", coordinator: "Coordinator", coach: "Assistant coach", viewer: "View only" };
export const ROLE_HELP: Record<Role, string> = {
  owner: "Everything, including coaches and roles.",
  admin: "Sets the team up and keeps it running: everything the head coach can do. For the person who handles the technology, coach or not.",
  coordinator: "Everything except team settings and roles.",
  coach: "Works on the playbook, scout, film and player development. Can't print, publish a player's profile, or change the roster or schedule.",
  viewer: "Can look, can't change or print anything.",
};

const ALL = [...PERMISSIONS];
/** What each role can do before a head coach changes anything. */
export const STANDARD: Record<Role, readonly Permission[]> = {
  owner: ALL,
  admin: ALL,
  coordinator: ALL.filter((p) => p !== "team.manage"),
  coach: ["playbook.edit", "results.view", "messages.reply", "scout.edit", "film.breakdown", "prospect.edit"],
  viewer: [],
};

/** A team's changes to the standard: role -> permission -> allowed. */
export type Overrides = Partial<Record<Role, Partial<Record<Permission, boolean>>>>;

/** Permissions that may be handed out or taken away. The head coach keeps everything; managing the team belongs to the head coach and admins and is not on the grid. */
export const customizable = (role: Role, p: Permission) => role !== "owner" && p !== "team.manage";

export function can(role: Role, permission: Permission, overrides: Overrides = {}): boolean {
  const standard = STANDARD[role].includes(permission);
  if (!customizable(role, permission)) return standard;
  return overrides[role]?.[permission] ?? standard;
}

export function permissionsFor(role: Role, overrides: Overrides = {}): Permission[] {
  return PERMISSIONS.filter((p) => can(role, p, overrides));
}

export const asRole = (v: string): Role => ((ROLES as readonly string[]).includes(v) ? (v as Role) : "viewer");

// ---------- what a school has bought ----------

export const PRODUCT_STATUSES = ["active", "trial", "off"] as const;
export type ProductStatus = (typeof PRODUCT_STATUSES)[number];
export const PLANS = ["bundle", "module", "pilot"] as const;
export type Plan = (typeof PLANS)[number];

export interface Entitlement {
  product: Product;
  status: ProductStatus;
  plan: Plan | null;
  /** last day of access, YYYY-MM-DD (null = no end date) */
  endsOn: string | null;
}

/** Until RepWon says otherwise: every team has Install (as before Breakdown existed) and nothing else. */
export const DEFAULT_STATUS: Record<Product, ProductStatus> = { install: "active", breakdown: "off", prospect: "off" };

/** Whether a team can use a product today. */
export function productOn(rows: Entitlement[], product: Product, today: string): boolean {
  if (COMING_SOON.includes(product)) return false;
  const row = rows.find((r) => r.product === product);
  if (!row) return DEFAULT_STATUS[product] !== "off";
  if (row.status === "off") return false;
  return !row.endsOn || row.endsOn >= today;
}
