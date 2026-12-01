/**
 * Player access. A player signs in to their own account (username and
 * password) and holds the roster spot they claimed with the team's join code
 * (src/shared/accounts). Who the player is comes from the account alone; a
 * small cookie only remembers which team and position they're studying.
 *
 * A coach who takes an account off a roster spot, or removes the player,
 * ends that player's access at once.
 */
import "server-only";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import type { players, teams } from "@/db/schema";
import { auth } from "@/lib/auth";
import { spotsForUser } from "@/shared/accounts/server";
import { getSessionUser } from "./teams";

const COOKIE = "repwon_spot";
const MAX_AGE = 60 * 60 * 24 * 180;

/** What the player is studying right now. Never trusted for identity: it only picks among the account's own spots. */
export interface StudyChoice {
  playerId: string;
  position: string;
}

const cleanPosition = (raw: string) => raw.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 4);

export function encodeChoice(choice: StudyChoice): string {
  return `${choice.playerId}:${cleanPosition(choice.position)}`;
}

export function decodeChoice(value: string | undefined): StudyChoice | null {
  if (!value) return null;
  const [playerId, position = ""] = value.split(":");
  if (!playerId || !/^[0-9a-f-]{36}$/i.test(playerId)) return null;
  return { playerId, position: cleanPosition(position) };
}

/** Remember the team (roster spot) and position the player picked. */
export async function setStudyChoice(choice: StudyChoice) {
  (await cookies()).set(COOKIE, encodeChoice(choice), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    maxAge: MAX_AGE,
    path: "/",
  });
}

/** Sign the player out of their account on this device. */
export async function signOutPlayer() {
  const jar = await cookies();
  jar.delete(COOKIE);
  // the cookie from before accounts; nothing reads it any more
  jar.delete("reps_player");
  try {
    await auth.api.signOut({ headers: await headers() });
  } catch {
    /* no session to end */
  }
}

export type CurrentPlayer = {
  player: typeof players.$inferSelect;
  team: typeof teams.$inferSelect;
  position: string;
};

/** Pick the spot and position to study from the account's spots and the remembered choice. Pure. */
export function resolveSpot<S extends { player: { id: string; positions: string[] } }>(spots: S[], choice: StudyChoice | null): { spot: S; position: string } | null {
  const spot = spots.find((s) => s.player.id === choice?.playerId) ?? spots[0];
  if (!spot) return null;
  const remembered = spot.player.id === choice?.playerId ? choice.position : "";
  return { spot, position: remembered || spot.player.positions[0] || "QB" };
}

export async function currentPlayer(): Promise<CurrentPlayer | null> {
  const user = await getSessionUser();
  if (!user) return null;
  const spots = await spotsForUser(user.id);
  const picked = resolveSpot(spots, decodeChoice((await cookies()).get(COOKIE)?.value));
  if (!picked) return null;
  return { ...picked.spot, position: picked.position };
}

export async function requirePlayer(): Promise<CurrentPlayer> {
  const p = await currentPlayer();
  if (!p) redirect("/join");
  return p;
}
