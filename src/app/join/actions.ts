"use server";
import { eq } from "drizzle-orm";
import { redirect } from "next/navigation";
import { db } from "@/db";
import { teams } from "@/db/schema";
import { setStudyChoice, signOutPlayer } from "@/server/player-session";
import { getSessionUser, normalizeJoinCode } from "@/server/teams";
import { audit } from "@/shared/access/audit";
import { AccountError, claimSpot, createPlayerAccount, spotsForUser } from "@/shared/accounts/server";

const UUID = /^[0-9a-f-]{36}$/i;

async function teamByCode(code: string) {
  const clean = normalizeJoinCode(code);
  if (!clean) redirect("/join?e=1");
  const [team] = await db.select().from(teams).where(eq(teams.joinCode, clean));
  if (!team) redirect("/join?e=1");
  return team;
}

/** A player picks their name on the roster and makes their account. */
export async function createAccountAction(code: string, playerId: string, fd: FormData) {
  const team = await teamByCode(code);
  if (!UUID.test(playerId)) redirect(`/join/${code}`);
  // someone already signed in links their own account instead (the roster page shows how)
  if (await getSessionUser()) redirect(`/join/${code}`);
  const username = String(fd.get("username") ?? "").trim();
  const guardianEmail = String(fd.get("guardianEmail") ?? "").trim();
  const password = String(fd.get("password") ?? "");
  let userId: string;
  try {
    ({ userId } = await createPlayerAccount({ teamId: team.id, playerId, username, password, guardianEmail }));
  } catch (err) {
    if (!(err instanceof AccountError)) throw err;
    const back = new URLSearchParams({ e: err.message, u: username.slice(0, 40), g: guardianEmail.slice(0, 254) });
    redirect(`/join/${code}/${playerId}?${back}`);
  }
  await audit(team.id, { id: userId, name: username }, "roster.account_created", { playerId });
  await setStudyChoice({ playerId, position: "" });
  redirect("/study");
}

/** A player who already has an account takes their spot on another team. */
export async function claimSpotAction(code: string, playerId: string) {
  const team = await teamByCode(code);
  const user = await getSessionUser();
  if (!user) redirect(`/sign-in?next=${encodeURIComponent(`/join/${code}`)}`);
  if (user.kind !== "player" || !UUID.test(playerId)) redirect(`/join/${code}`);
  if (!(await claimSpot(team.id, playerId, user.id))) redirect(`/join/${code}?e=taken`);
  await audit(team.id, { id: user.id, name: user.name }, "roster.account_linked", { playerId });
  await setStudyChoice({ playerId, position: "" });
  redirect("/study");
}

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
