"use server";
import { redirect } from "next/navigation";
import { audit } from "@/shared/access/audit";
import { hasProduct } from "@/shared/access/server";
import { requirePlayer } from "@/shared/teams";
import { category, text, workoutResults } from "@/prospect/forms";
import { ProspectError } from "@/prospect/server/profiles";
import { logWorkout } from "@/prospect/server/training";

/**
 * A player logs their own workout. The player and team come from their
 * account, never from the form, so a player can only ever log for themselves.
 */
export async function logOwnWorkoutAction(fd: FormData) {
  const me = await requirePlayer();
  if (!(await hasProduct(me.team.id, "prospect"))) redirect("/study");
  const kind = category(fd.get("kind"));
  try {
    await logWorkout(me.team.id, me.player.id, { kind, performedOn: text(fd, "performedOn"), planId: text(fd, "planId") || null, notes: text(fd, "notes"), results: workoutResults(fd) }, { role: "player", userId: me.player.userId, name: me.player.name });
  } catch (err) {
    if (!(err instanceof ProspectError)) throw err;
    redirect(`/study/prospect/log?kind=${kind}&e=${encodeURIComponent(err.message)}`);
  }
  await audit(me.team.id, { id: me.player.userId, name: me.player.name }, "prospect.workout_logged", { playerId: me.player.id, by: "player" });
  redirect("/study/prospect?logged=1");
}
