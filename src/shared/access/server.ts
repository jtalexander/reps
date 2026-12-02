/**
 * Access checks for pages and actions: is this person a coach on the team,
 * has the school bought this product, and may this coach's role do this.
 * Server only.
 */
import "server-only";
import { and, desc, eq, inArray } from "drizzle-orm";
import { redirect } from "next/navigation";
import { db, headCoachChanges, teamCoaches, teamProducts, teamRolePermissions, users, type Db } from "@/shared/db";
import { audit } from "./audit";
import { requireCoach } from "@/server/teams";
import { asRole, can, customizable, PERMISSION_INFO, PERMISSIONS, PLANS, PRODUCT_LABEL, PRODUCT_STATUSES, PRODUCTS, productOn, ROLES, type Entitlement, type Overrides, type Permission, type Plan, type Product, type ProductStatus, type Role } from "./permissions";

const today = () => new Date().toISOString().slice(0, 10);

export async function entitlements(teamId: string, database: Db = db): Promise<Entitlement[]> {
  const rows = await database.select().from(teamProducts).where(eq(teamProducts.teamId, teamId));
  return rows.map((r) => ({ product: r.product, status: r.status, plan: r.plan, endsOn: r.endsOn }));
}

/** Whether the team can use a product today. */
export async function hasProduct(teamId: string, product: Product, database: Db = db): Promise<boolean> {
  return productOn(await entitlements(teamId, database), product, today());
}

export async function roleOverrides(teamId: string, database: Db = db): Promise<Overrides> {
  const rows = await database.select().from(teamRolePermissions).where(eq(teamRolePermissions.teamId, teamId));
  const out: Overrides = {};
  for (const r of rows) {
    const role = asRole(r.role);
    if ((PERMISSIONS as readonly string[]).includes(r.permission)) (out[role] ??= {})[r.permission as Permission] = r.allowed;
  }
  return out;
}

/** The coach, his team, his role, what the school has, and what he may do. */
export async function getAccess(teamId: string) {
  const base = await requireCoach(teamId);
  const [rows, overrides] = await Promise.all([entitlements(teamId), roleOverrides(teamId)]);
  const role = asRole(base.role);
  const day = today();
  return {
    ...base,
    role,
    products: Object.fromEntries(PRODUCTS.map((p) => [p, productOn(rows, p, day)])) as Record<Product, boolean>,
    can: (permission: Permission) => can(role, permission, overrides),
  };
}

export class NotAllowed extends Error {}

/**
 * For actions: the coach must have this permission, and the school must have
 * the product it belongs to. Throws a plain message the page can show.
 */
export async function requirePermission(teamId: string, permission: Permission, action?: string, detail?: Record<string, unknown>) {
  const access = await getAccess(teamId);
  const product = PERMISSION_INFO[permission].product;
  if (product !== "shared" && !access.products[product]) throw new NotAllowed(`${PRODUCT_LABEL[product]} isn't on your school's plan.`);
  if (!access.can(permission)) throw new NotAllowed("Your role on this team can't do that. Ask your head coach.");
  // named actions go in the audit log as they start
  if (action) await audit(teamId, access.user, action, detail);
  return access;
}

/**
 * Of these teams, the ones where this coach holds the permission (for pages that
 * reach across a program, like the roster's ticks). Teams they don't coach are left out.
 */
export async function permittedTeams(userId: string, teamIds: string[], permission: Permission, database: Db = db): Promise<Set<string>> {
  if (!teamIds.length) return new Set();
  const rows = await database
    .select({ teamId: teamCoaches.teamId, role: teamCoaches.role })
    .from(teamCoaches)
    .where(and(eq(teamCoaches.userId, userId), inArray(teamCoaches.teamId, teamIds)));
  const out = new Set<string>();
  for (const r of rows) if (can(asRole(r.role), permission, await roleOverrides(r.teamId, database))) out.add(r.teamId);
  return out;
}

/** Install's changing actions: any coach whose role may change the playbook. */
export const requireEditor = (teamId: string, action?: string) => requirePermission(teamId, "playbook.edit", action ? `install.${action}` : undefined);

/** For pages: send a coach whose school doesn't have the product to the page that says so. */
export async function requireProduct(teamId: string, product: Product) {
  const access = await getAccess(teamId);
  // each product's home page explains what the school is missing
  if (!access.products[product]) redirect(product === "install" ? `/t/${teamId}` : `/t/${teamId}/${product}`);
  return access;
}

// ---------- head coach: roles on his team ----------

export async function setCoachRole(teamId: string, userId: string, role: Role, database: Db = db) {
  if (!ROLES.includes(role) || role === "owner") throw new Error("Pick admin, coordinator, assistant coach or view only.");
  // the head coach's own row never changes here
  const [row] = await database
    .update(teamCoaches)
    .set({ role })
    .where(and(eq(teamCoaches.teamId, teamId), eq(teamCoaches.userId, userId)))
    .returning({ role: teamCoaches.role });
  if (!row) throw new Error("Coach not found.");
}

export async function setRolePermission(teamId: string, role: Role, permission: Permission, allowed: boolean, by: string, database: Db = db) {
  if (!ROLES.includes(role) || !PERMISSIONS.includes(permission) || !customizable(role, permission)) throw new Error("That can't be changed.");
  await database
    .insert(teamRolePermissions)
    .values({ teamId, role, permission, allowed, updatedBy: by })
    .onConflictDoUpdate({ target: [teamRolePermissions.teamId, teamRolePermissions.role, teamRolePermissions.permission], set: { allowed, updatedBy: by } });
}

/** Swap the seats: the named coach becomes head coach, the current head coach stays on as an admin. */
async function seatHeadCoach(teamId: string, toUserId: string, database: Db) {
  await database.transaction(async (tx) => {
    const staff = await tx.select({ userId: teamCoaches.userId, role: teamCoaches.role }).from(teamCoaches).where(eq(teamCoaches.teamId, teamId));
    const current = staff.find((c) => c.role === "owner");
    if (!staff.some((c) => c.userId === toUserId)) throw new Error("That coach is no longer on the team.");
    if (current?.userId === toUserId) throw new Error("That coach already is the head coach.");
    if (current) await tx.update(teamCoaches).set({ role: "admin" }).where(and(eq(teamCoaches.teamId, teamId), eq(teamCoaches.userId, current.userId)));
    await tx.update(teamCoaches).set({ role: "owner" }).where(and(eq(teamCoaches.teamId, teamId), eq(teamCoaches.userId, toUserId)));
  });
}

/**
 * The head coach hands his own seat to another coach and stays on as an
 * admin. His own decision, so it takes effect at once.
 */
export async function transferHeadCoach(teamId: string, fromUserId: string, toUserId: string, database: Db = db) {
  if (!(await coachIsOwner(teamId, fromUserId, database))) throw new Error("Only the head coach can hand over his seat.");
  await seatHeadCoach(teamId, toUserId, database);
}

export type HeadCoachChange = typeof headCoachChanges.$inferSelect;

export async function pendingHeadCoachChange(teamId: string, database: Db = db): Promise<HeadCoachChange | null> {
  const [row] = await database
    .select()
    .from(headCoachChanges)
    .where(and(eq(headCoachChanges.teamId, teamId), eq(headCoachChanges.status, "pending")))
    .orderBy(desc(headCoachChanges.createdAt));
  return row ?? null;
}

/** An admin asks for a new head coach. Nothing changes until a second person approves. */
export async function requestHeadCoachChange(teamId: string, requestedBy: string, toUserId: string, database: Db = db): Promise<HeadCoachChange> {
  if (requestedBy === toUserId) throw new Error("You can't name yourself head coach. Ask the head coach or another admin to name you.");
  if (await pendingHeadCoachChange(teamId, database)) throw new Error("A head coach change is already waiting for approval.");
  const staff = await database.select({ userId: teamCoaches.userId, role: teamCoaches.role }).from(teamCoaches).where(eq(teamCoaches.teamId, teamId));
  const target = staff.find((c) => c.userId === toUserId);
  if (!target) throw new Error("Coach not found.");
  if (target.role === "owner") throw new Error("That coach already is the head coach.");
  const [row] = await database.insert(headCoachChanges).values({ teamId, toUserId, requestedBy }).returning();
  return row!;
}

/** Who on the team may approve a request: the head coach or an admin, but not the person who asked and not the person named. */
export function mayDecide(change: Pick<HeadCoachChange, "requestedBy" | "toUserId">, userId: string, role: Role): boolean {
  return (role === "owner" || role === "admin") && userId !== change.requestedBy && userId !== change.toUserId;
}

/**
 * Approve or decline a waiting request. `byRepWon` is RepWon's own admin
 * stepping in when a team has nobody else who can approve (the head coach
 * left and one admin remains).
 */
export async function decideHeadCoachChange(teamId: string, changeId: string, decider: { id: string; role: Role | null; byRepWon?: boolean }, approve: boolean, database: Db = db): Promise<HeadCoachChange> {
  const change = await pendingHeadCoachChange(teamId, database);
  if (!change || change.id !== changeId) throw new Error("That request is no longer waiting.");
  if (!decider.byRepWon && !(decider.role && mayDecide(change, decider.id, decider.role))) {
    throw new Error("A second person has to approve this: the head coach or another admin, not the person who asked or the person named.");
  }
  if (approve) await seatHeadCoach(teamId, change.toUserId, database);
  const [row] = await database
    .update(headCoachChanges)
    .set({ status: approve ? "approved" : "declined", decidedBy: decider.id, decidedAt: new Date() })
    .where(and(eq(headCoachChanges.id, change.id), eq(headCoachChanges.status, "pending")))
    .returning();
  return row!;
}

/** The person who asked takes the request back. */
export async function cancelHeadCoachChange(teamId: string, changeId: string, userId: string, database: Db = db) {
  const change = await pendingHeadCoachChange(teamId, database);
  if (!change || change.id !== changeId) throw new Error("That request is no longer waiting.");
  if (change.requestedBy !== userId) throw new Error("Only the person who asked can cancel it.");
  await database.update(headCoachChanges).set({ status: "cancelled", decidedBy: userId, decidedAt: new Date() }).where(eq(headCoachChanges.id, change.id));
}

/** Every request still waiting, across teams: for RepWon's admin page. */
export async function allPendingHeadCoachChanges(database: Db = db) {
  return database.select().from(headCoachChanges).where(eq(headCoachChanges.status, "pending")).orderBy(desc(headCoachChanges.createdAt));
}

export async function userNames(ids: string[], database: Db = db): Promise<Record<string, string>> {
  if (!ids.length) return {};
  const rows = await database.select({ id: users.id, name: users.name }).from(users);
  return Object.fromEntries(rows.filter((r) => ids.includes(r.id)).map((r) => [r.id, r.name]));
}

/** Back to the standard permissions for every role. */
export async function resetRolePermissions(teamId: string, database: Db = db) {
  await database.delete(teamRolePermissions).where(eq(teamRolePermissions.teamId, teamId));
}

export async function coachIsOwner(teamId: string, userId: string, database: Db = db) {
  const [row] = await database.select({ role: teamCoaches.role }).from(teamCoaches).where(and(eq(teamCoaches.teamId, teamId), eq(teamCoaches.userId, userId)));
  return row?.role === "owner";
}

// ---------- RepWon admin: what each school has bought ----------

export async function setTeamProduct(teamId: string, product: Product, input: { status: ProductStatus; plan: Plan | null; endsOn: string | null; note?: string }, by: string, database: Db = db) {
  if (!PRODUCTS.includes(product) || !PRODUCT_STATUSES.includes(input.status)) throw new Error("Unknown product or status.");
  if (input.plan && !PLANS.includes(input.plan)) throw new Error("Unknown plan.");
  if (input.endsOn && !/^\d{4}-\d{2}-\d{2}$/.test(input.endsOn)) throw new Error("The end date isn't a date.");
  const values = { status: input.status, plan: input.plan, endsOn: input.endsOn, note: input.note ?? "", updatedBy: by };
  await database
    .insert(teamProducts)
    .values({ teamId, product, startsOn: today(), ...values })
    .onConflictDoUpdate({ target: [teamProducts.teamId, teamProducts.product], set: values });
}

/** Every team's products, for the admin page. */
export async function allEntitlements(database: Db = db) {
  return database
    .select({ teamId: teamProducts.teamId, product: teamProducts.product, status: teamProducts.status, plan: teamProducts.plan, startsOn: teamProducts.startsOn, endsOn: teamProducts.endsOn, note: teamProducts.note, updatedAt: teamProducts.updatedAt, by: users.name })
    .from(teamProducts)
    .leftJoin(users, eq(users.id, teamProducts.updatedBy));
}
