/**
 * Development plans and workouts. Server only; every query filters by team.
 *
 * Who may call what is decided by the caller (a coach's permission, the
 * signed-in player, or a trainer's grant); these functions make sure a row
 * can only ever be written for a player of the given team.
 */
import "server-only";
import { and, asc, desc, eq, inArray } from "drizzle-orm";
import { db, players, type Db } from "@/shared/db";
import type { Category, Point, Source } from "../metrics";
import type { MetricSeries } from "../publish";
import { prospectMetrics, prospectPlans, prospectResults, prospectWorkouts, type PlanItem } from "../db/schema";
import { ProspectError, isId, listMetrics } from "./profiles";

export type Plan = typeof prospectPlans.$inferSelect;
export type Workout = typeof prospectWorkouts.$inferSelect;
export type Result = typeof prospectResults.$inferSelect;

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const cleanDate = (v: string | null | undefined) => (v && DATE.test(v) && !Number.isNaN(Date.parse(v)) ? v : null);
const int = (v: number | null | undefined, lo: number, hi: number) => (typeof v === "number" && Number.isFinite(v) && v >= lo && v <= hi ? Math.round(v) : null);

async function playerOnTeam(teamId: string, playerId: string, database: Db) {
  if (!isId(playerId)) return false;
  const [row] = await database
    .select({ id: players.id })
    .from(players)
    .where(and(eq(players.teamId, teamId), eq(players.id, playerId), eq(players.active, true)));
  return Boolean(row);
}

// ---------- plans ----------

export interface PlanInput {
  kind: Category;
  name: string;
  notes: string;
  items: PlanItem[];
  startsOn: string | null;
  endsOn: string | null;
}

async function cleanItems(teamId: string, items: PlanItem[], database: Db): Promise<PlanItem[]> {
  const own = new Map((await listMetrics(teamId, { archived: true }, database)).map((m) => [m.id, m]));
  return items
    .map((i) => {
      const metric = i.metricId ? own.get(i.metricId) : undefined;
      return {
        exercise: (i.exercise.trim() || metric?.label || "").slice(0, 60),
        metricId: metric?.id ?? null,
        sets: int(i.sets, 1, 50),
        reps: int(i.reps, 1, 500),
        target: i.target.trim().slice(0, 40),
      };
    })
    .filter((i) => i.exercise)
    .slice(0, 30);
}

export async function createPlan(teamId: string, playerId: string, input: PlanInput, createdBy: string, database: Db = db): Promise<string> {
  if (!(await playerOnTeam(teamId, playerId, database))) throw new ProspectError("That player isn't on this team.");
  const name = input.name.trim().slice(0, 80);
  if (!name) throw new ProspectError("Give the plan a name.");
  const [row] = await database
    .insert(prospectPlans)
    .values({ teamId, playerId, kind: input.kind, name, notes: input.notes.trim().slice(0, 1000), items: await cleanItems(teamId, input.items, database), startsOn: cleanDate(input.startsOn), endsOn: cleanDate(input.endsOn), createdBy })
    .returning({ id: prospectPlans.id });
  return row!.id;
}

export async function setPlanActive(teamId: string, planId: string, active: boolean, database: Db = db) {
  if (!isId(planId)) return;
  await database
    .update(prospectPlans)
    .set({ active })
    .where(and(eq(prospectPlans.teamId, teamId), eq(prospectPlans.id, planId)));
}

export async function deletePlan(teamId: string, planId: string, database: Db = db) {
  if (!isId(planId)) return;
  await database.delete(prospectPlans).where(and(eq(prospectPlans.teamId, teamId), eq(prospectPlans.id, planId)));
}

export async function listPlans(teamId: string, playerId: string, kinds?: readonly Category[], database: Db = db): Promise<Plan[]> {
  if (!isId(playerId)) return [];
  const rows = await database
    .select()
    .from(prospectPlans)
    .where(and(eq(prospectPlans.teamId, teamId), eq(prospectPlans.playerId, playerId)))
    .orderBy(desc(prospectPlans.active), desc(prospectPlans.createdAt));
  return kinds ? rows.filter((p) => kinds.includes(p.kind)) : rows;
}

// ---------- workouts ----------

export interface ResultInput {
  metricId: string | null;
  exercise: string;
  value: number | null;
  sets: number | null;
  reps: number | null;
}

export interface WorkoutInput {
  kind: Category;
  performedOn: string;
  planId: string | null;
  notes: string;
  results: ResultInput[];
}

export interface Logger {
  role: Source;
  userId: string | null;
  name: string;
  /** a trainer who measured the numbers themselves: every result is marked verified */
  verify?: { name: string; organization: string } | null;
}

/**
 * Log one workout with its results. A result's measurable must be one of the
 * team's, in the workout's category; anything else is kept as a plain
 * exercise name. Future dates are refused.
 */
export async function logWorkout(teamId: string, playerId: string, input: WorkoutInput, by: Logger, database: Db = db): Promise<string> {
  if (!(await playerOnTeam(teamId, playerId, database))) throw new ProspectError("That player isn't on this team.");
  const performedOn = cleanDate(input.performedOn);
  if (!performedOn) throw new ProspectError("Pick the day of the workout.");
  if (performedOn > new Date(Date.now() + 86_400_000).toISOString().slice(0, 10)) throw new ProspectError("A workout can't be logged for a day that hasn't happened.");
  const metrics = new Map((await listMetrics(teamId, {}, database)).map((m) => [m.id, m]));
  const rows = input.results
    .map((r) => {
      const metric = r.metricId ? metrics.get(r.metricId) : undefined;
      const usable = metric && metric.category === input.kind ? metric : undefined;
      const value = typeof r.value === "number" && Number.isFinite(r.value) && r.value >= 0 && r.value < 100_000 ? r.value : null;
      // a measurable from the other category keeps its name but not its link, so it never lands in that category's history
      return { metric: usable, exercise: (r.exercise.trim() || metric?.label || "").slice(0, 60), value, sets: int(r.sets, 1, 50), reps: int(r.reps, 1, 500) };
    })
    .filter((r) => r.exercise && (r.value !== null || r.sets !== null || r.reps !== null))
    .slice(0, 30);
  if (rows.length === 0) throw new ProspectError("Add at least one exercise with a result.");
  let planId: string | null = null;
  if (input.planId && isId(input.planId)) {
    const [plan] = await database
      .select({ id: prospectPlans.id })
      .from(prospectPlans)
      .where(and(eq(prospectPlans.teamId, teamId), eq(prospectPlans.playerId, playerId), eq(prospectPlans.id, input.planId)));
    planId = plan?.id ?? null;
  }
  return database.transaction(async (tx) => {
    const [workout] = await tx
      .insert(prospectWorkouts)
      .values({ teamId, playerId, planId, kind: input.kind, performedOn, notes: input.notes.trim().slice(0, 600), loggedByRole: by.role, loggedBy: by.userId, loggedByName: by.name.slice(0, 80) })
      .returning({ id: prospectWorkouts.id });
    const verified = by.role === "trainer" && by.verify ? { verifiedBy: by.userId, verifiedByName: by.verify.name.slice(0, 80), verifiedByOrg: by.verify.organization.slice(0, 80), verifiedAt: new Date() } : {};
    await tx.insert(prospectResults).values(
      rows.map((r) => ({
        teamId,
        playerId,
        workoutId: workout!.id,
        metricId: r.metric?.id ?? null,
        exercise: r.exercise,
        value: r.value,
        unit: r.metric?.unit ?? "",
        sets: r.sets,
        reps: r.reps,
        source: by.role,
        performedOn,
        // only a measured number can be verified
        ...(r.value !== null ? verified : {}),
      })),
    );
    return workout!.id;
  });
}

export async function deleteWorkout(teamId: string, workoutId: string, database: Db = db) {
  if (!isId(workoutId)) return;
  await database.delete(prospectWorkouts).where(and(eq(prospectWorkouts.teamId, teamId), eq(prospectWorkouts.id, workoutId)));
}

/** A player's workouts, newest first, each with its results. */
export async function listWorkouts(teamId: string, playerId: string, opts: { kinds?: readonly Category[]; limit?: number } = {}, database: Db = db) {
  if (!isId(playerId)) return [];
  const all = await database
    .select()
    .from(prospectWorkouts)
    .where(and(eq(prospectWorkouts.teamId, teamId), eq(prospectWorkouts.playerId, playerId)))
    .orderBy(desc(prospectWorkouts.performedOn), desc(prospectWorkouts.createdAt));
  const workouts = (opts.kinds ? all.filter((w) => opts.kinds!.includes(w.kind)) : all).slice(0, opts.limit ?? 50);
  if (workouts.length === 0) return [];
  const results = await database
    .select()
    .from(prospectResults)
    .where(
      and(
        eq(prospectResults.teamId, teamId),
        inArray(
          prospectResults.workoutId,
          workouts.map((w) => w.id),
        ),
      ),
    )
    .orderBy(asc(prospectResults.createdAt));
  return workouts.map((w) => ({ ...w, results: results.filter((r) => r.workoutId === w.id) }));
}

/**
 * A trainer marks a number as one they saw themselves. The result must be the
 * given player's, on the given team, and carry a measured value; the caller
 * has already checked the trainer's grant for the workout's category.
 */
export async function verifyResult(teamId: string, playerId: string, resultId: string, by: { userId: string; name: string; organization: string }, database: Db = db): Promise<boolean> {
  if (!isId(resultId) || !isId(playerId)) return false;
  const rows = await database
    .update(prospectResults)
    .set({ verifiedBy: by.userId, verifiedByName: by.name.slice(0, 80), verifiedByOrg: by.organization.slice(0, 80), verifiedAt: new Date() })
    .where(and(eq(prospectResults.teamId, teamId), eq(prospectResults.playerId, playerId), eq(prospectResults.id, resultId)))
    .returning({ id: prospectResults.id, value: prospectResults.value });
  return rows.length === 1;
}

/** The category of the workout a result belongs to (what a trainer's grant is checked against). */
export async function resultCategory(teamId: string, playerId: string, resultId: string, database: Db = db): Promise<Category | null> {
  if (!isId(resultId) || !isId(playerId)) return null;
  const [row] = await database
    .select({ kind: prospectWorkouts.kind, value: prospectResults.value })
    .from(prospectResults)
    .innerJoin(prospectWorkouts, and(eq(prospectWorkouts.id, prospectResults.workoutId), eq(prospectWorkouts.teamId, teamId)))
    .where(and(eq(prospectResults.teamId, teamId), eq(prospectResults.playerId, playerId), eq(prospectResults.id, resultId)));
  return row && row.value !== null ? row.kind : null;
}

/** A player's history on every measurable that has numbers, for progress and for the public profile. */
export async function metricSeries(teamId: string, playerId: string, kinds?: readonly Category[], database: Db = db): Promise<MetricSeries[]> {
  if (!isId(playerId)) return [];
  const rows = await database
    .select({ result: prospectResults, metric: prospectMetrics })
    .from(prospectResults)
    .innerJoin(prospectMetrics, and(eq(prospectMetrics.id, prospectResults.metricId), eq(prospectMetrics.teamId, teamId)))
    .where(and(eq(prospectResults.teamId, teamId), eq(prospectResults.playerId, playerId)))
    .orderBy(asc(prospectMetrics.sort), asc(prospectResults.performedOn));
  const out = new Map<string, MetricSeries>();
  for (const { result, metric } of rows) {
    if (result.value === null || (kinds && !kinds.includes(metric.category))) continue;
    const series = out.get(metric.id) ?? { metricId: metric.id, label: metric.label, unit: metric.unit, category: metric.category, better: metric.better, points: [] as Point[] };
    series.points.push({
      value: result.value,
      on: result.performedOn,
      source: result.source,
      verified: Boolean(result.verifiedAt),
      verifiedBy: result.verifiedByName,
      verifiedOrg: result.verifiedByOrg,
      verifiedAt: result.verifiedAt ? result.verifiedAt.toISOString().slice(0, 10) : null,
    });
    out.set(metric.id, series);
  }
  return [...out.values()];
}
