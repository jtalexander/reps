/**
 * The program roster: one kid, a spot on each team of the program they're on.
 *
 * A program (a school's football program) has teams: Varsity, JV Blue,
 * Freshman... A kid on JV and Varsity has a roster spot (a `players` row) on
 * each, joined by the same `person_id`. Every team-scoped page keeps reading its
 * own spots, so nothing outside the roster had to change. Name and class year are
 * the same on all of a kid's spots; jersey and positions are per team, copied
 * from their other team when a team is ticked. Unticking takes them off that team
 * and keeps their history there. Server only.
 */
import "server-only";
import { and, asc, desc, eq, inArray } from "drizzle-orm";
import { db, players, programs, teams, type Db } from "@/shared/db";
import type { RosterPlayer } from "./server";

const isId = (s: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);

export interface ProgramTeam {
  id: string;
  name: string;
}

/** The program this team belongs to, and its teams in the order they were made. */
export async function programOf(teamId: string, database: Db = db): Promise<{ id: string; name: string; teams: ProgramTeam[] } | null> {
  const [row] = await database
    .select({ id: programs.id, name: programs.name })
    .from(teams)
    .innerJoin(programs, eq(programs.id, teams.programId))
    .where(eq(teams.id, teamId));
  if (!row) return null;
  const list = await database.select({ id: teams.id, name: teams.name }).from(teams).where(eq(teams.programId, row.id)).orderBy(asc(teams.createdAt));
  return { ...row, teams: list };
}

/** Every spot (on the team or removed) on every team of this team's program. */
export async function programSpots(teamId: string, database: Db = db): Promise<RosterPlayer[]> {
  const program = await programOf(teamId, database);
  if (!program) return [];
  return database
    .select()
    .from(players)
    .where(inArray(players.teamId, program.teams.map((t) => t.id)))
    .orderBy(asc(players.name));
}

/** A kid's spots in this team's program. */
async function personSpots(teamId: string, personId: string, database: Db): Promise<RosterPlayer[]> {
  if (!isId(personId)) return [];
  const program = await programOf(teamId, database);
  if (!program) return [];
  return database
    .select()
    .from(players)
    .where(and(eq(players.personId, personId), inArray(players.teamId, program.teams.map((t) => t.id))))
    .orderBy(desc(players.active), desc(players.updatedAt));
}

/**
 * Tick (on) or untick (off) a kid of the program for a team of the same
 * program. A new spot copies their name, class year, jersey and positions, and
 * their account if they have one, so the team shows up in their Study. Unticking
 * keeps their history on that team. False when the kid isn't in this program.
 */
export async function setOnTeam(teamId: string, personId: string, on: boolean, database: Db = db): Promise<boolean> {
  const spots = await personSpots(teamId, personId, database);
  if (!spots.length) return false;
  const here = spots.find((s) => s.teamId === teamId);
  if (!on) {
    if (here?.active) await database.update(players).set({ active: false }).where(and(eq(players.teamId, teamId), eq(players.id, here.id)));
    return true;
  }
  if (here) {
    if (!here.active) await database.update(players).set({ active: true }).where(and(eq(players.teamId, teamId), eq(players.id, here.id)));
    return true;
  }
  const from = spots[0]!; // active first, most recently changed
  let account = spots.find((s) => s.userId)?.userId ?? null;
  if (account) {
    // an account holds one spot per team: if it already has another one here, this spot waits for its own claim
    const [taken] = await database.select({ id: players.id }).from(players).where(and(eq(players.teamId, teamId), eq(players.userId, account)));
    if (taken) account = null;
  }
  await database.insert(players).values({
    teamId,
    personId,
    name: from.name,
    classYear: from.classYear,
    guardianEmail: spots.find((s) => s.guardianEmail)?.guardianEmail ?? null,
    jersey: from.jersey,
    positions: from.positions,
    userId: account,
  });
  return true;
}

/** Keep a kid's name, class year and parent email the same on all their spots in the program, after a coach changed one. */
export async function syncPerson(teamId: string, playerId: string, database: Db = db): Promise<void> {
  if (!isId(playerId)) return;
  const [spot] = await database
    .select()
    .from(players)
    .where(and(eq(players.teamId, teamId), eq(players.id, playerId)));
  if (!spot) return;
  const program = await programOf(teamId, database);
  if (!program || program.teams.length < 2) return;
  await database
    .update(players)
    .set({ name: spot.name, classYear: spot.classYear, guardianEmail: spot.guardianEmail })
    .where(and(eq(players.personId, spot.personId), inArray(players.teamId, program.teams.map((t) => t.id))));
}

/** Rename the program (shown once it has a second team). */
export async function renameProgram(teamId: string, name: string, database: Db = db): Promise<void> {
  const clean = name.replace(/\s+/g, " ").trim().slice(0, 80);
  const program = await programOf(teamId, database);
  if (clean && program) await database.update(programs).set({ name: clean }).where(eq(programs.id, program.id));
}
