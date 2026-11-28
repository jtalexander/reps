"use server";
/** Head coach actions: who has which role, and what each role may do. */
import { revalidatePath } from "next/cache";
import { PERMISSIONS, ROLES, type Permission, type Role } from "@/shared/access/permissions";
import { coachIsOwner, requirePermission, resetRolePermissions, setCoachRole, setRolePermission, transferHeadCoach } from "@/shared/access/server";

type Result = { ok: true } | { ok: false; error: string };
const fail = (err: unknown): Result => ({ ok: false, error: err instanceof Error ? err.message : String(err) });

export async function setCoachRoleAction(teamId: string, userId: string, role: string): Promise<Result> {
  try {
    await requirePermission(teamId, "team.manage");
    if (await coachIsOwner(teamId, userId)) throw new Error("The head coach's role can't be changed here.");
    if (!(ROLES as readonly string[]).includes(role)) throw new Error("Unknown role.");
    await setCoachRole(teamId, userId, role as Role);
    revalidatePath(`/t/${teamId}`, "layout");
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
    revalidatePath(`/t/${teamId}`, "layout");
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

export async function resetRolePermissionsAction(teamId: string): Promise<Result> {
  try {
    await requirePermission(teamId, "team.manage");
    await resetRolePermissions(teamId);
    revalidatePath(`/t/${teamId}`, "layout");
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

/** The head coach hands his seat to another coach and stays on as an admin. */
export async function makeHeadCoachAction(teamId: string, userId: string): Promise<Result> {
  try {
    const access = await requirePermission(teamId, "team.manage");
    if (access.role !== "owner") throw new Error("Only the head coach can hand over his seat.");
    await transferHeadCoach(teamId, access.user.id, userId);
    revalidatePath(`/t/${teamId}`, "layout");
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}
