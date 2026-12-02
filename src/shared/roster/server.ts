/**
 * The roster, for every RepWon product. Server only. The only code that adds,
 * changes or deletes roster rows (linking a player's sign-in is in
 * `src/shared/accounts`); a unit test holds that. Products look players up here
 * and may join the roster table read-only in their own queries, always on
 * team_id too.
 *
 * Everything takes a team id and never finds a player by id alone. Permission
 * checks and the audit log are the caller's (`requirePermission(teamId,
 * "roster.manage", ...)`), as for every other service.
 */
import "server-only";
import { and, asc, eq, sql } from "drizzle-orm";
import { db, players, type Db } from "@/shared/db";
import { deleteAccountIfUnused } from "@/shared/accounts/server";
import { cleanJersey, cleanName, cleanPositions, parseRosterLines } from "./rules";

export type RosterPlayer = typeof players.$inferSelect;

const isId = (s: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);

/** The team's players by name; removed players only when asked. */
export async function listRoster(teamId: string, opts: { includeRemoved?: boolean } = {}, database: Db = db): Promise<RosterPlayer[]> {
  const where = opts.includeRemoved ? eq(players.teamId, teamId) : and(eq(players.teamId, teamId), eq(players.active, true));
  return database.select().from(players).where(where).orderBy(asc(players.name));
}

/** One player of this team, or null (also for a malformed id, or a removed player when `activeOnly`). */
export async function rosterPlayer(teamId: string, playerId: string, opts: { activeOnly?: boolean } = {}, database: Db = db): Promise<RosterPlayer | null> {
  if (!isId(playerId)) return null;
  const where = and(eq(players.teamId, teamId), eq(players.id, playerId), opts.activeOnly ? eq(players.active, true) : undefined);
  const [row] = await database.select().from(players).where(where);
  return row ?? null;
}

/** Add players from lines like "Sam K 7, QB" (see parseRosterLines). Returns how many were added. */
export async function addPlayers(teamId: string, text: string, database: Db = db): Promise<number> {
  const rows = parseRosterLines(text).map((p) => ({ teamId, ...p }));
  if (rows.length) await database.insert(players).values(rows);
  return rows.length;
}

export async function updatePlayer(teamId: string, playerId: string, input: { name: string; jersey: string; positions: string }, database: Db = db): Promise<void> {
  if (!isId(playerId)) return;
  await database
    .update(players)
    .set({ name: cleanName(input.name) || "Player", jersey: cleanJersey(input.jersey), positions: cleanPositions(input.positions) })
    .where(and(eq(players.teamId, teamId), eq(players.id, playerId)));
}

/** Off the roster, history kept. */
export async function removePlayer(teamId: string, playerId: string, database: Db = db): Promise<void> {
  if (!isId(playerId)) return;
  await database.update(players).set({ active: false }).where(and(eq(players.teamId, teamId), eq(players.id, playerId)));
}

/**
 * Delete for good. Each product's rows about the player go with it (they
 * cascade), and the player's account too once it holds no other roster spot.
 */
export async function deletePlayer(teamId: string, playerId: string, database: Db = db): Promise<void> {
  if (!isId(playerId)) return;
  const rows = await database
    .delete(players)
    .where(and(eq(players.teamId, teamId), eq(players.id, playerId)))
    .returning({ userId: players.userId });
  for (const r of rows) if (r.userId) await deleteAccountIfUnused(r.userId, database);
}

export async function deleteAllPlayers(teamId: string, database: Db = db): Promise<number> {
  const rows = await database.delete(players).where(eq(players.teamId, teamId)).returning({ id: players.id, userId: players.userId });
  for (const r of rows) if (r.userId) await deleteAccountIfUnused(r.userId, database);
  return rows.length;
}

export async function rosterCounts(teamId: string, database: Db = db): Promise<{ players: number; removed: number }> {
  const [r] = await database
    .select({
      players: sql<number>`count(*)::int`,
      removed: sql<number>`count(*) filter (where not ${players.active})::int`,
    })
    .from(players)
    .where(eq(players.teamId, teamId));
  return { players: r?.players ?? 0, removed: r?.removed ?? 0 };
}
