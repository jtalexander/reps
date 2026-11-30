"use server";
/** Head coach and admin actions: who has which role, what each role may do, and changing the head coach. Every one is logged. */
import { revalidatePath } from "next/cache";
import { audit } from "@/shared/access/audit";
import { PERMISSION_INFO, PERMISSIONS, ROLE_LABEL, ROLES, type Permission, type Role } from "@/shared/access/permissions";
import {
  cancelHeadCoachChange,
  coachIsOwner,
  decideHeadCoachChange,
  requestHeadCoachChange,
  requirePermission,
  resetRolePermissions,
  setCoachRole,
  setRolePermission,
  transferHeadCoach,
  userNames,
} from "@/shared/access/server";

type Result = { ok: true } | { ok: false; error: string };
const fail = (err: unknown): Result => ({ ok: false, error: err instanceof Error ? err.message : String(err) });
const fresh = (teamId: string) => revalidatePath(`/t/${teamId}`, "layout");
const nameOf = async (userId: string) => (await userNames([userId]))[userId] ?? "a coach";

export async function setCoachRoleAction(teamId: string, userId: string, role: string): Promise<Result> {
  try {
    const { user } = await requirePermission(teamId, "team.manage");
    if (await coachIsOwner(teamId, userId)) throw new Error("The head coach's role can't be changed here.");
    if (!(ROLES as readonly string[]).includes(role)) throw new Error("Unknown role.");
    await setCoachRole(teamId, userId, role as Role);
    await audit(teamId, user, "access.role_changed", { coach: await nameOf(userId), coachId: userId, to: ROLE_LABEL[role as Role] });
    fresh(teamId);
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

export async function setRolePermissionAction(teamId: string, role: string, permission: string, allowed: boolean): Promise<Result> {
  try {
    const { user } = await requirePermission(teamId, "team.manage");
    if (!(ROLES as readonly string[]).includes(role) || !(PERMISSIONS as readonly string[]).includes(permission)) throw new Error("Unknown role or permission.");
    await setRolePermission(teamId, role as Role, permission as Permission, allowed, user.id);
    await audit(teamId, user, "access.permission_changed", { role: ROLE_LABEL[role as Role], permission: PERMISSION_INFO[permission as Permission].label, allowed });
    fresh(teamId);
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

export async function resetRolePermissionsAction(teamId: string): Promise<Result> {
  try {
    const { user } = await requirePermission(teamId, "team.manage");
    await resetRolePermissions(teamId);
    await audit(teamId, user, "access.permissions_reset");
    fresh(teamId);
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

/**
 * Make another coach the head coach. The head coach doing it himself takes
 * effect at once (he stays on as an admin). An admin doing it only asks: a
 * second person has to approve.
 */
export async function makeHeadCoachAction(teamId: string, userId: string): Promise<Result & { waiting?: boolean }> {
  try {
    const access = await requirePermission(teamId, "team.manage");
    const coach = await nameOf(userId);
    if (access.role === "owner") {
      await transferHeadCoach(teamId, access.user.id, userId);
      await audit(teamId, access.user, "access.head_coach_handed_over", { to: coach, toId: userId });
      fresh(teamId);
      return { ok: true };
    }
    const change = await requestHeadCoachChange(teamId, access.user.id, userId);
    await audit(teamId, access.user, "access.head_coach_change_requested", { to: coach, toId: userId, requestId: change.id });
    fresh(teamId);
    return { ok: true, waiting: true };
  } catch (err) {
    return fail(err);
  }
}

export async function decideHeadCoachChangeAction(teamId: string, changeId: string, approve: boolean): Promise<Result> {
  try {
    const access = await requirePermission(teamId, "team.manage");
    const change = await decideHeadCoachChange(teamId, changeId, { id: access.user.id, role: access.role }, approve);
    await audit(teamId, access.user, approve ? "access.head_coach_change_approved" : "access.head_coach_change_declined", { to: await nameOf(change.toUserId), toId: change.toUserId, askedBy: await nameOf(change.requestedBy), requestId: change.id });
    fresh(teamId);
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

export async function cancelHeadCoachChangeAction(teamId: string, changeId: string): Promise<Result> {
  try {
    const access = await requirePermission(teamId, "team.manage");
    await cancelHeadCoachChange(teamId, changeId, access.user.id);
    await audit(teamId, access.user, "access.head_coach_change_cancelled", { requestId: changeId });
    fresh(teamId);
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}
