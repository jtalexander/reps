"use server";
/**
 * A trainer's actions. Each one finds the trainer's own live grant first
 * (by grant id AND the signed-in account), then checks that the grant covers
 * this kind of data and this right. The player and team always come from the
 * grant, never from the form.
 */
import { redirect } from "next/navigation";
import { audit } from "@/shared/access/audit";
import { hasProduct } from "@/shared/access/server";
import { requireUser } from "@/shared/teams";
import { category, text, workoutResults } from "@/prospect/forms";
import { ProspectError } from "@/prospect/server/profiles";
import { acceptGrant, trainerGrant, trainerMay } from "@/prospect/server/trainers";
import { logWorkout, resultCategory, verifyResult } from "@/prospect/server/training";

async function myGrant(grantId: string) {
  const user = await requireUser(`/trainer/${grantId}`);
  const found = await trainerGrant(grantId, user.id);
  // a school that no longer has Prospect ends its trainers' access with it
  if (!found || !(await hasProduct(found.grant.teamId, "prospect"))) redirect("/trainer");
  return { user, grant: found.grant };
}

export async function acceptGrantAction(code: string) {
  const user = await requireUser(`/trainer/join/${code}`);
  const grantId = await acceptGrant(code, user.id);
  if (!grantId) redirect(`/trainer/join/${code}`);
  const found = await trainerGrant(grantId, user.id);
  if (found) await audit(found.grant.teamId, user, "prospect.trainer_joined", { playerId: found.grant.playerId, grantId });
  redirect(`/trainer/${grantId}`);
}

export async function trainerLogAction(grantId: string, fd: FormData) {
  const { user, grant } = await myGrant(grantId);
  const kind = category(fd.get("kind"));
  if (!trainerMay(grant, user.id, "log", kind)) redirect(`/trainer/${grantId}`);
  // "I measured these myself" marks the numbers verified, if this trainer may verify
  const measured = fd.get("measured") === "on" && trainerMay(grant, user.id, "verify", kind);
  try {
    await logWorkout(
      grant.teamId,
      grant.playerId,
      { kind, performedOn: text(fd, "performedOn"), planId: text(fd, "planId") || null, notes: text(fd, "notes"), results: workoutResults(fd) },
      { role: "trainer", userId: user.id, name: grant.trainerName, verify: measured ? { name: grant.trainerName, organization: grant.organization } : null },
    );
  } catch (err) {
    if (!(err instanceof ProspectError)) throw err;
    redirect(`/trainer/${grantId}?kind=${kind}&e=${encodeURIComponent(err.message)}#log`);
  }
  await audit(grant.teamId, { id: user.id, name: `${grant.trainerName} (trainer)` }, "prospect.workout_logged", { playerId: grant.playerId, by: "trainer", verified: measured });
  redirect(`/trainer/${grantId}?logged=1`);
}

export async function verifyResultAction(grantId: string, resultId: string) {
  const { user, grant } = await myGrant(grantId);
  const kind = await resultCategory(grant.teamId, grant.playerId, resultId);
  if (!kind || !trainerMay(grant, user.id, "verify", kind)) redirect(`/trainer/${grantId}`);
  if (await verifyResult(grant.teamId, grant.playerId, resultId, { userId: user.id, name: grant.trainerName, organization: grant.organization }))
    await audit(grant.teamId, { id: user.id, name: `${grant.trainerName} (trainer)` }, "prospect.result_verified", { playerId: grant.playerId, resultId });
  redirect(`/trainer/${grantId}#workouts`);
}
