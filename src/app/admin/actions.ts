"use server";
/** Reps admin actions. Each one checks the admin first. */
import { revalidatePath } from "next/cache";
import { requireAdmin, setAiAccess, setAiCap } from "@/server/admin";
import { PLANS, PRODUCT_STATUSES, PRODUCTS, type Plan, type Product, type ProductStatus } from "@/shared/access/permissions";
import { audit } from "@/shared/access/audit";
import { decideHeadCoachChange, setTeamProduct, userNames } from "@/shared/access/server";

const UUID = /^[0-9a-f-]{36}$/i;

export async function setAiAccessAction(teamId: string, access: "on" | "off"): Promise<void> {
  await requireAdmin();
  if (!UUID.test(teamId) || (access !== "on" && access !== "off")) return;
  await setAiAccess(teamId, access);
  revalidatePath("/admin");
}

export async function setAiCapAction(teamId: string, fd: FormData): Promise<void> {
  await requireAdmin();
  if (!UUID.test(teamId)) return;
  const raw = String(fd.get("cap") ?? "").replace(/[^0-9]/g, "");
  await setAiCap(teamId, raw ? Math.min(100000, Number(raw)) : null);
  revalidatePath("/admin");
}

/** Record what a school has: each product on, on trial or off, how it was sold, and an end date if there is one. */
export async function setTeamProductAction(teamId: string, product: string, fd: FormData): Promise<void> {
  const admin = await requireAdmin();
  const status = String(fd.get("status") ?? "");
  const plan = String(fd.get("plan") ?? "");
  const endsOn = String(fd.get("endsOn") ?? "");
  const note = String(fd.get("note") ?? "").trim().slice(0, 300);
  if (!UUID.test(teamId) || !(PRODUCTS as readonly string[]).includes(product) || !(PRODUCT_STATUSES as readonly string[]).includes(status)) return;
  await setTeamProduct(
    teamId,
    product as Product,
    { status: status as ProductStatus, plan: (PLANS as readonly string[]).includes(plan) ? (plan as Plan) : null, endsOn: /^\d{4}-\d{2}-\d{2}$/.test(endsOn) ? endsOn : null, note },
    admin.id,
  );
  await audit(teamId, { id: admin.id, name: `${admin.name} (RepWon)` }, "product.changed", { product, status, plan: plan || null, endsOn: endsOn || null, note });
  revalidatePath("/admin/subscriptions");
}

/** RepWon approves or declines a head coach change for a team with nobody else who can. */
export async function decideHeadCoachChangeAsRepWonAction(teamId: string, changeId: string, approve: boolean): Promise<void> {
  const admin = await requireAdmin();
  if (!UUID.test(teamId) || !UUID.test(changeId)) return;
  const change = await decideHeadCoachChange(teamId, changeId, { id: admin.id, role: null, byRepWon: true }, approve);
  const names = await userNames([change.toUserId, change.requestedBy]);
  await audit(teamId, { id: admin.id, name: `${admin.name} (RepWon)` }, approve ? "access.head_coach_change_approved" : "access.head_coach_change_declined", { to: names[change.toUserId], askedBy: names[change.requestedBy], requestId: change.id });
  revalidatePath("/admin");
}
