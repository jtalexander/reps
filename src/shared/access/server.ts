/**
 * Access checks for pages and actions: is this person a coach on the team,
 * has the school bought this product, and may this coach's role do this.
 * Server only.
 */
import "server-only";
import { and, eq } from "drizzle-orm";
import { redirect } from "next/navigation";
import { db, teamCoaches, teamProducts, teamRolePermissions, users, type Db } from "@/shared/db";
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
export async function requirePermission(teamId: string, permission: Permission) {
  const access = await getAccess(teamId);
  const product = PERMISSION_INFO[permission].product;
  if (product !== "shared" && !access.products[product]) throw new NotAllowed(`${PRODUCT_LABEL[product]} isn't on your school's plan.`);
  if (!access.can(permission)) throw new NotAllowed("Your role on this team can't do that. Ask your head coach.");
  return access;
}

/** Install's changing actions: any coach whose role may change the playbook. */
export const requireEditor = (teamId: string) => requirePermission(teamId, "playbook.edit");

/** For pages: send a coach whose school doesn't have the product to the page that says so. */
export async function requireProduct(teamId: string, product: Product) {
  const access = await getAccess(teamId);
  if (!access.products[product]) redirect(product === "breakdown" ? `/t/${teamId}/breakdown` : `/t/${teamId}`);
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

/**
 * Hand the head coach's seat to another coach on the team. The person giving
 * it up stays on as an admin, so whoever set the team up can pass it to the
 * head coach and keep running it for him.
 */
export async function transferHeadCoach(teamId: string, fromUserId: string, toUserId: string, database: Db = db) {
  if (fromUserId === toUserId) throw new Error("That coach already is the head coach.");
  await database.transaction(async (tx) => {
    const [from] = await tx.select({ role: teamCoaches.role }).from(teamCoaches).where(and(eq(teamCoaches.teamId, teamId), eq(teamCoaches.userId, fromUserId)));
    const [to] = await tx.select({ role: teamCoaches.role }).from(teamCoaches).where(and(eq(teamCoaches.teamId, teamId), eq(teamCoaches.userId, toUserId)));
    if (from?.role !== "owner") throw new Error("Only the head coach can hand over his seat.");
    if (!to) throw new Error("Coach not found.");
    await tx.update(teamCoaches).set({ role: "admin" }).where(and(eq(teamCoaches.teamId, teamId), eq(teamCoaches.userId, fromUserId)));
    await tx.update(teamCoaches).set({ role: "owner" }).where(and(eq(teamCoaches.teamId, teamId), eq(teamCoaches.userId, toUserId)));
  });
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
    .select({ teamId: teamProducts.teamId, product: teamProducts.product, status: teamProducts.status, plan: teamProducts.plan, endsOn: teamProducts.endsOn, updatedAt: teamProducts.updatedAt, by: users.name })
    .from(teamProducts)
    .leftJoin(users, eq(users.id, teamProducts.updatedBy));
}
