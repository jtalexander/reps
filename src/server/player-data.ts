/**
 * Player data: what RepWon keeps about players, and deleting it for good.
 * Deleting a player removes their answers, practice schedule, lesson
 * progress, questions they asked and flags they raised (all cascade), and
 * their account too once it holds no other roster spot.
 */
import { and, eq, sql } from "drizzle-orm";
import { db, type Db } from "@/db";
import { players } from "@/db/schema";
import { deleteAccountIfUnused } from "@/shared/accounts/server";

export async function deletePlayer(teamId: string, playerId: string, database: Db = db) {
  const rows = await database
    .delete(players)
    .where(and(eq(players.teamId, teamId), eq(players.id, playerId)))
    .returning({ userId: players.userId });
  for (const r of rows) if (r.userId) await deleteAccountIfUnused(r.userId, database);
}

export async function deleteAllPlayers(teamId: string, database: Db = db) {
  const rows = await database.delete(players).where(eq(players.teamId, teamId)).returning({ id: players.id, userId: players.userId });
  for (const r of rows) if (r.userId) await deleteAccountIfUnused(r.userId, database);
  return rows.length;
}

export async function playerDataCounts(teamId: string, database: Db = db) {
  const [r] = await database
    .select({
      players: sql<number>`count(*)::int`,
      removed: sql<number>`count(*) filter (where not ${players.active})::int`,
    })
    .from(players)
    .where(eq(players.teamId, teamId));
  return { players: r?.players ?? 0, removed: r?.removed ?? 0 };
}
