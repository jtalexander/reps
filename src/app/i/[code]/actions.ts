"use server";
import { redirect } from "next/navigation";
import { setStudyChoice } from "@/server/player-session";
import { getSessionUser } from "@/server/teams";
import { audit } from "@/shared/access/audit";
import { AccountError, claimSpot, createPlayerAccount, guardianHasPlayerAccount } from "@/shared/accounts/server";
import { inviteByCode, markInviteUsed } from "@/shared/roster/invites";

/** A player opens their link and makes their account for that roster spot. */
export async function createAccountFromInviteAction(code: string, fd: FormData) {
  const found = await inviteByCode(code);
  if (!found.ok) redirect(`/i/${code}`);
  // someone already signed in adds the team to their own account instead (the page shows how)
  if (await getSessionUser()) redirect(`/i/${code}`);
  const username = String(fd.get("username") ?? "").trim();
  // the coach's parent email wins; the player types one only when the roster has none
  const guardianEmail = found.player.guardianEmail ?? String(fd.get("guardianEmail") ?? "").trim();
  const password = String(fd.get("password") ?? "");
  const { team, player, invite } = found;
  // one account for every team: a parent email already on a player account is probably this player again
  if (!fd.get("differentPlayer") && (await guardianHasPlayerAccount(guardianEmail))) {
    redirect(`/i/${code}?${new URLSearchParams({ dup: "1", u: username.slice(0, 40), g: found.player.guardianEmail ? "" : guardianEmail.slice(0, 254) })}`);
  }
  let userId: string;
  try {
    ({ userId } = await createPlayerAccount({ teamId: team.id, playerId: player.id, username, password, guardianEmail }));
  } catch (err) {
    if (!(err instanceof AccountError)) throw err;
    const back = new URLSearchParams({ e: err.message, u: username.slice(0, 40), g: found.player.guardianEmail ? "" : guardianEmail.slice(0, 254) });
    redirect(`/i/${code}?${back}`);
  }
  await markInviteUsed(invite.id);
  await audit(team.id, { id: userId, name: username }, "roster.account_created", { playerId: player.id, via: "invite" });
  await setStudyChoice({ playerId: player.id, position: "" });
  redirect("/study");
}

/** A player who already has an account (on another team) takes this spot with it. */
export async function claimWithInviteAction(code: string) {
  const user = await getSessionUser();
  if (!user) redirect(`/sign-in?next=${encodeURIComponent(`/i/${code}`)}`);
  const found = await inviteByCode(code);
  if (!found.ok || user.kind !== "player") redirect(`/i/${code}`);
  const { team, player, invite } = found;
  if (!(await claimSpot(team.id, player.id, user.id))) redirect(`/i/${code}?e=${encodeURIComponent("That spot couldn't be added to your account. Ask your coach.")}`);
  await markInviteUsed(invite.id);
  await audit(team.id, { id: user.id, name: user.name }, "roster.account_linked", { playerId: player.id, via: "invite" });
  await setStudyChoice({ playerId: player.id, position: "" });
  redirect("/study");
}
