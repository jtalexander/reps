"use server";
import { redirect } from "next/navigation";
import { setStudyChoice, signOutPlayer } from "@/server/player-session";
import { getSessionUser } from "@/server/teams";
import { spotsForUser } from "@/shared/accounts/server";

/** Switch to another team the player is already on. */
export async function chooseSpotAction(playerId: string) {
  const user = await getSessionUser();
  if (!user) redirect("/join");
  const spots = await spotsForUser(user.id);
  if (spots.some((s) => s.player.id === playerId)) await setStudyChoice({ playerId, position: "" });
  redirect("/study");
}

export async function signOutAction() {
  await signOutPlayer();
  redirect("/join");
}
