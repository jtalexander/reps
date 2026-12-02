/**
 * Player invite links: the only way a player makes an account. Each kid gets one
 * link (/i/<code>), good once, for 30 days, for that kid alone: in a program it
 * covers every team they're on (making the account claims all their spots). A
 * coach can copy it again, make a new one (the old one stops working) or cancel
 * it. There is no team code any more: nobody can claim a name that isn't theirs.
 *
 * Everything takes a team id; the link's code is the only lookup without one,
 * and it is a secret.
 */
import "server-only";
import { randomBytes } from "node:crypto";
import { and, desc, eq, gt, inArray, isNull } from "drizzle-orm";
import { db, playerInvites, players, teams, type Db } from "@/shared/db";
import { programOf } from "./program";

export const INVITE_DAYS = 30;
const isId = (s: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);
const newCode = () => randomBytes(18).toString("base64url");
export const isInviteCode = (s: string) => /^[A-Za-z0-9_-]{24}$/.test(s);

export type Invite = typeof playerInvites.$inferSelect;

const live = (now: Date) => and(isNull(playerInvites.usedAt), isNull(playerInvites.cancelledAt), gt(playerInvites.expiresAt, now));

/** A new link for a player who has no account yet; any earlier link stops working. Null when the spot can't be invited. */
export async function createInvite(teamId: string, playerId: string, createdBy: string | null, now = new Date(), database: Db = db): Promise<Invite | null> {
  if (!isId(playerId)) return null;
  const [player] = await database
    .select({ id: players.id })
    .from(players)
    .where(and(eq(players.teamId, teamId), eq(players.id, playerId), eq(players.active, true), isNull(players.userId)));
  if (!player) return null;
  await cancelInvites(teamId, [playerId], now, database); // one live link per kid, across the program
  const [row] = await database
    .insert(playerInvites)
    .values({ teamId, playerId, code: newCode(), createdBy, createdAt: now, expiresAt: new Date(now.getTime() + INVITE_DAYS * 86_400_000) })
    .returning();
  return row ?? null;
}

/**
 * Links for every active player with no account and no live link, or only for
 * the ones picked (playerIds), in one go: a program with 150 freshmen is one
 * insert, not 150. Returns how many were made.
 */
export async function inviteEveryone(teamId: string, createdBy: string | null, now = new Date(), database: Db = db, playerIds?: string[]): Promise<number> {
  const picked = playerIds?.filter(isId);
  if (picked && !picked.length) return 0;
  const open = await database
    .select({ id: players.id })
    .from(players)
    .where(and(eq(players.teamId, teamId), eq(players.active, true), isNull(players.userId), picked ? inArray(players.id, picked) : undefined));
  const have = await liveInvites(teamId, now, database);
  const rows = open
    .filter((p) => !have.has(p.id))
    .map((p) => ({ teamId, playerId: p.id, code: newCode(), createdBy, createdAt: now, expiresAt: new Date(now.getTime() + INVITE_DAYS * 86_400_000) }));
  if (rows.length) await database.insert(playerInvites).values(rows);
  return rows.length;
}

/**
 * These spots of this team, and the same kids' spots on the program's other
 * teams: one kid, one link. Returns this team's spot id for every spot id.
 */
async function kidSpots(teamId: string, playerIds: string[] | null, database: Db): Promise<Map<string, string>> {
  const program = await programOf(teamId, database);
  if (!program) return new Map();
  const mine = await database
    .select({ id: players.id, personId: players.personId })
    .from(players)
    .where(playerIds ? and(eq(players.teamId, teamId), inArray(players.id, playerIds)) : eq(players.teamId, teamId));
  if (!mine.length) return new Map();
  const here = new Map(mine.map((m) => [m.personId, m.id]));
  const all = await database
    .select({ id: players.id, personId: players.personId })
    .from(players)
    .where(and(inArray(players.personId, [...here.keys()]), inArray(players.teamId, program.teams.map((t) => t.id))));
  return new Map(all.map((a) => [a.id, here.get(a.personId)!]));
}

/** Stop these players' links, including one made for the same kid on another team of the program. */
export async function cancelInvites(teamId: string, playerIds: string[], now = new Date(), database: Db = db): Promise<void> {
  const ids = playerIds.filter(isId);
  if (!ids.length) return;
  const spots = [...(await kidSpots(teamId, ids, database)).keys()];
  if (!spots.length) return;
  await database
    .update(playerInvites)
    .set({ cancelledAt: now })
    .where(and(inArray(playerInvites.playerId, spots), isNull(playerInvites.usedAt), isNull(playerInvites.cancelledAt)));
}

/** Each player's live link, for the Roster page: also one made for the same kid on another team of the program. */
export async function liveInvites(teamId: string, now = new Date(), database: Db = db): Promise<Map<string, Invite>> {
  const toHere = await kidSpots(teamId, null, database);
  if (!toHere.size) return new Map();
  const rows = await database
    .select()
    .from(playerInvites)
    .where(and(inArray(playerInvites.playerId, [...toHere.keys()]), live(now)))
    .orderBy(desc(playerInvites.createdAt));
  const out = new Map<string, Invite>();
  for (const r of rows) {
    const here = toHere.get(r.playerId)!;
    if (!out.has(here)) out.set(here, r);
  }
  return out;
}

export type InviteLookup =
  | { ok: true; invite: Invite; player: typeof players.$inferSelect; team: typeof teams.$inferSelect }
  | { ok: false; reason: "unknown" | "used" | "cancelled" | "expired" | "claimed" | "removed" };

/** What a link opens: the spot it is for, or why it no longer works. */
export async function inviteByCode(code: string, now = new Date(), database: Db = db): Promise<InviteLookup> {
  if (!isInviteCode(code)) return { ok: false, reason: "unknown" };
  const [row] = await database
    .select({ invite: playerInvites, player: players, team: teams })
    .from(playerInvites)
    .innerJoin(players, and(eq(players.id, playerInvites.playerId), eq(players.teamId, playerInvites.teamId)))
    .innerJoin(teams, eq(teams.id, playerInvites.teamId))
    .where(eq(playerInvites.code, code));
  if (!row) return { ok: false, reason: "unknown" };
  if (row.invite.usedAt) return { ok: false, reason: "used" };
  if (row.invite.cancelledAt) return { ok: false, reason: "cancelled" };
  if (row.invite.expiresAt <= now) return { ok: false, reason: "expired" };
  if (!row.player.active) return { ok: false, reason: "removed" };
  if (row.player.userId) return { ok: false, reason: "claimed" };
  return { ok: true, ...row };
}

/** The link did its job: it never works again. False if it was already used. */
export async function markInviteUsed(inviteId: string, now = new Date(), database: Db = db): Promise<boolean> {
  const rows = await database
    .update(playerInvites)
    .set({ usedAt: now })
    .where(and(eq(playerInvites.id, inviteId), isNull(playerInvites.usedAt)))
    .returning({ id: playerInvites.id });
  return rows.length === 1;
}
