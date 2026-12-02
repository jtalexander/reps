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
import { and, asc, eq, inArray, isNull, notInArray, sql } from "drizzle-orm";
import { db, players, users, type Db } from "@/shared/db";
import { deleteAccountIfUnused, setAccountGuardian } from "@/shared/accounts/server";
import { syncPerson } from "./program";
import { alreadyOnRoster, cleanGuardianEmail, classYearFrom, schoolYearEnd, cleanJersey, cleanName, cleanPositions, parseRosterCsv, parseRosterLines, type NewPlayer } from "./rules";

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

async function insertPlayers(teamId: string, list: NewPlayer[], database: Db): Promise<number> {
  const rows = list.map((p) => ({ teamId, name: p.name, jersey: p.jersey, positions: p.positions, classYear: p.classYear ?? null, guardianEmail: p.guardianEmail ?? null }));
  if (rows.length) await database.insert(players).values(rows);
  return rows.length;
}

/** Add players from lines like "Sam K 7, QB" (see parseRosterLines). Returns how many were added. */
export async function addPlayers(teamId: string, text: string, database: Db = db): Promise<number> {
  return insertPlayers(teamId, parseRosterLines(text), database);
}

/**
 * Add players from a roster spreadsheet saved as CSV (see parseRosterCsv): first
 * name and last initial only, other columns never stored. Players already on the
 * roster (same name and number) are skipped, so a file can be uploaded again.
 */
export async function addPlayersFromCsv(teamId: string, csv: string, today = new Date(), database: Db = db): Promise<{ added: number; alreadyOn: number; error: string | null }> {
  const file = parseRosterCsv(csv, today);
  if (file.error) return { added: 0, alreadyOn: 0, error: file.error };
  const current = await listRoster(teamId, {}, database);
  const fresh = file.players.filter((p) => !alreadyOnRoster(p, current));
  return { added: await insertPlayers(teamId, fresh, database), alreadyOn: file.players.length - fresh.length, error: null };
}

/** `grade` takes a grade ("7", "Jr") or a class year ("2031"); blank clears it. */
/**
 * A coach's edit. `guardianEmail` (the parent's) changes only when given: an
 * address that isn't one leaves it as it was and returns "bad_email"; a blank one
 * clears it. Never called with a player's own input: players can't change it.
 */
export async function updatePlayer(
  teamId: string,
  playerId: string,
  input: { name: string; jersey: string; positions: string; grade?: string; guardianEmail?: string },
  today = new Date(),
  database: Db = db,
): Promise<"ok" | "bad_email"> {
  if (!isId(playerId)) return "ok";
  const typed = input.guardianEmail?.trim();
  const guardian = typed === undefined ? undefined : typed === "" ? null : cleanGuardianEmail(typed);
  const badEmail = Boolean(typed) && !guardian;
  await database
    .update(players)
    .set({
      name: cleanName(input.name) || "Player",
      jersey: cleanJersey(input.jersey),
      positions: cleanPositions(input.positions),
      ...(input.grade === undefined ? {} : { classYear: classYearFrom(input.grade, today) }),
      ...(guardian === undefined || badEmail ? {} : { guardianEmail: guardian }),
    })
    .where(and(eq(players.teamId, teamId), eq(players.id, playerId)));
  // name, class year and parent email are the kid's, the same on every team of the program
  await syncPerson(teamId, playerId, database);
  if (guardian) await guardianToAccount(teamId, playerId, database);
  return badEmail ? "bad_email" : "ok";
}

/**
 * A kid made their account before the roster had a parent email, so they typed
 * one. The coach checks it and confirms it: it becomes the roster's. Returns
 * false when there's nothing to confirm.
 */
export async function confirmTypedGuardian(teamId: string, playerId: string, database: Db = db): Promise<boolean> {
  if (!isId(playerId)) return false;
  const [row] = await database
    .select({ typed: users.guardianEmail })
    .from(players)
    .innerJoin(users, eq(users.id, players.userId))
    .where(and(eq(players.teamId, teamId), eq(players.id, playerId), isNull(players.guardianEmail)));
  const email = cleanGuardianEmail(row?.typed);
  if (!email) return false;
  await database.update(players).set({ guardianEmail: email }).where(and(eq(players.teamId, teamId), eq(players.id, playerId)));
  await syncPerson(teamId, playerId, database);
  return true;
}

/** The roster's parent email goes on the player's account too, where password resets are sent. */
async function guardianToAccount(teamId: string, playerId: string, database: Db) {
  const [row] = await database
    .select({ userId: players.userId, email: players.guardianEmail })
    .from(players)
    .where(and(eq(players.teamId, teamId), eq(players.id, playerId)));
  if (row?.userId && row.email) await setAccountGuardian(row.userId, row.email, database);
}

/**
 * A player sets their own graduation year (a reclass, or a team that never set
 * it). It changes every team they are on now; teams they have left keep the year
 * they had, so history stays as it was. A grade ("10") or a year ("2029"), still
 * in school. Returns the spots changed, or null when the input isn't a class year.
 */
export async function setOwnClassYear(userId: string, raw: string, today = new Date(), database: Db = db): Promise<Array<{ teamId: string; playerId: string }> | null> {
  const year = classYearFrom(raw, today);
  const end = schoolYearEnd(today);
  if (!year || year < end || year > end + 12) return null;
  return database
    .update(players)
    .set({ classYear: year })
    .where(and(eq(players.userId, userId), eq(players.active, true)))
    .returning({ teamId: players.teamId, playerId: players.id });
}

/**
 * Start a new season: every active player not in `returning` comes off the
 * roster (history kept, like Remove). Returns how many came off.
 */
export async function startSeason(teamId: string, returning: string[], database: Db = db): Promise<number> {
  const keep = returning.filter(isId);
  const where = keep.length
    ? and(eq(players.teamId, teamId), eq(players.active, true), notInArray(players.id, keep))
    : and(eq(players.teamId, teamId), eq(players.active, true));
  const off = await database.update(players).set({ active: false }).where(where).returning({ id: players.id });
  return off.length;
}

/** Put removed players back on the roster. */
export async function restorePlayers(teamId: string, playerIds: string[], database: Db = db): Promise<void> {
  const ids = playerIds.filter(isId);
  if (ids.length) await database.update(players).set({ active: true }).where(and(eq(players.teamId, teamId), inArray(players.id, ids)));
}

/** Several off the roster at once, history kept. Returns how many came off. */
export async function removePlayers(teamId: string, playerIds: string[], database: Db = db): Promise<number> {
  const ids = playerIds.filter(isId);
  if (!ids.length) return 0;
  const off = await database
    .update(players)
    .set({ active: false })
    .where(and(eq(players.teamId, teamId), eq(players.active, true), inArray(players.id, ids)))
    .returning({ id: players.id });
  return off.length;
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
