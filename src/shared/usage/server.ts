/** Recording and reading how long players spend in the app. Server only; every query is scoped by team. */
import "server-only";
import { and, desc, eq, gte, sql } from "drizzle-orm";
import { ACTIVITY_KINDS, db, playerActivity, type ActivityKind, type Db } from "@/shared/db";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** The page reports every 15 seconds; anything much bigger is a stalled tab catching up, and is not time spent. */
const MAX_STEP = 30;

export const KIND_LABEL: Record<ActivityKind, string> = {
  home: "Study home",
  prospect: "Development plan and workouts",
  lesson: "Lessons",
  study_set: "Study sets",
  practice: "Practice quizzes",
  quiz: "Play quizzes",
  plays: "Looking at plays",
  scout: "Scout cards",
  film: "Film",
  ask: "Asking the playbook",
  media: "Signals, pictures and video",
  messages: "Messages",
};

/** One beat from an open player page: start the visit, or add the seconds since the last beat. */
export async function recordActivity(teamId: string, playerId: string, visit: string, kind: string, ref: string, seconds: number, database: Db = db, idle = false) {
  if (!UUID.test(visit) || !(ACTIVITY_KINDS as readonly string[]).includes(kind)) return;
  const step = Math.max(0, Math.min(MAX_STEP, Math.round(seconds) || 0));
  // a beat is either time spent or time idle, never both
  const add = idle ? 0 : step;
  const addIdle = idle ? step : 0;
  await database
    .insert(playerActivity)
    .values({ id: visit, teamId, playerId, kind: kind as ActivityKind, ref: ref.slice(0, 80), seconds: add, idleSeconds: addIdle })
    .onConflictDoUpdate({
      target: playerActivity.id,
      // "last in" moves only when the player was actually there
      set: { seconds: sql`${playerActivity.seconds} + ${add}`, idleSeconds: sql`${playerActivity.idleSeconds} + ${addIdle}`, ...(idle ? {} : { lastAt: new Date() }) },
      // a visit belongs to the player who started it
      setWhere: and(eq(playerActivity.teamId, teamId), eq(playerActivity.playerId, playerId)),
    });
}

/** Seconds per player and kind since `days` ago, with when each was last in the app. */
export async function usageByPlayer(teamId: string, days: number, database: Db = db) {
  const since = new Date(Date.now() - days * 86_400_000);
  return database
    .select({
      playerId: playerActivity.playerId,
      kind: playerActivity.kind,
      seconds: sql<number>`sum(${playerActivity.seconds})::int`,
      idleSeconds: sql<number>`sum(${playerActivity.idleSeconds})::int`,
      visits: sql<number>`count(*)::int`,
      lastAt: sql<Date>`max(${playerActivity.lastAt})`,
    })
    .from(playerActivity)
    .where(and(eq(playerActivity.teamId, teamId), gte(playerActivity.startedAt, since)))
    .groupBy(playerActivity.playerId, playerActivity.kind);
}

/** One player's recent visits, newest first. */
export async function playerVisits(teamId: string, playerId: string, limit = 40, database: Db = db) {
  return database
    .select()
    .from(playerActivity)
    .where(and(eq(playerActivity.teamId, teamId), eq(playerActivity.playerId, playerId)))
    .orderBy(desc(playerActivity.startedAt))
    .limit(limit);
}

/** "1h 12m", "9m", "under a minute". */
export function duration(seconds: number): string {
  if (seconds < 60) return seconds > 0 ? "under a minute" : "none";
  const m = Math.round(seconds / 60);
  return m >= 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m}m`;
}
