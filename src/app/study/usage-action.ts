"use server";
import { requirePlayer } from "@/server/player-session";
import { recordActivity } from "@/shared/usage/server";

/** A beat from an open player page. The player comes from the signed cookie, never from the page. */
export async function usageAction(visit: string, kind: string, ref: string, seconds: number, idle = false): Promise<void> {
  const me = await requirePlayer();
  await recordActivity(me.team.id, me.player.id, visit, kind, ref, seconds, undefined, idle === true);
}
