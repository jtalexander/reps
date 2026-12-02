/**
 * Prospect against a real database: team separation, the publish and consent
 * rules, trainer access, workout logging, and quiz grades from Install.
 */
import { and, eq } from "drizzle-orm";
import type { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { createDb, type Db } from "@/db";
import { answers, players, plays, quizSessions, users } from "@/db/schema";
import { attempts, questions, topics } from "@/db/teach-schema";
import { prospectConsents, prospectHighlights, prospectPlans, prospectProfiles, prospectResults, prospectTrainerGrants, prospectWorkouts } from "@/prospect/db/schema";

let db: Db;
let pool: Pool;
let coach: { id: string; name: string };
let trainerId: string;
let otherTrainerId: string;
let teamA: string;
let teamB: string;
let sam: string; // team A
let eli: string; // team A
let bo: string; // team B
const stamp = Date.now().toString(36);
const day = (offset = 0) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);

const P = () => import("@/prospect/server/profiles");
const T = () => import("@/prospect/server/training");
const G = () => import("@/prospect/server/trainers");
const X = () => import("@/prospect/server/extras");
const PUB = () => import("@/prospect/server/public");

async function user(name: string) {
  const [u] = await db.insert(users).values({ name, email: `${name.toLowerCase().replace(/\W/g, "")}${stamp}@x.test` }).returning();
  return u!.id;
}
async function player(teamId: string, name: string) {
  const [p] = await db.insert(players).values({ teamId, name, positions: ["QB"], jersey: "7" }).returning();
  return p!.id;
}

beforeAll(async () => {
  process.env.DATABASE_URL = inject("dbUrl");
  ({ db, pool } = createDb(inject("dbUrl")));
  coach = { id: await user("Coach P"), name: "Coach P" };
  trainerId = await user("Dana Ruiz");
  otherTrainerId = await user("Other Trainer");
  const { createTeam } = await import("@/server/teams");
  teamA = (await createTeam(db, coach.id, `Prospect A ${stamp}`, "high_school")).id;
  teamB = (await createTeam(db, coach.id, `Prospect B ${stamp}`, "high_school")).id;
  sam = await player(teamA, "Sam K");
  eli = await player(teamA, "Eli W");
  bo = await player(teamB, "Bo T");
});
afterAll(async () => {
  await pool?.end();
});

describe("setup", () => {
  it("makes the team's page off by default, with its sport's measurables as rows", async () => {
    const { getSettings, listMetrics, addMetric, saveSettings, ProspectError } = await P();
    const settings = await getSettings(teamA, db);
    expect(settings.publicOn).toBe(false);
    expect(settings.slug).toMatch(/^prospect-a-/);
    const metrics = await listMetrics(teamA, {}, db);
    expect(metrics.map((m) => m.key)).toEqual(expect.arrayContaining(["bench", "forty"]));
    await addMetric(teamA, { label: "Hang clean", unit: "lb", category: "strength", better: "higher" }, db);
    await expect(addMetric(teamA, { label: "hang  clean", unit: "lb", category: "strength", better: "higher" }, db)).rejects.toBeInstanceOf(ProspectError);
    // team B's list is its own
    expect((await listMetrics(teamB, {}, db)).some((m) => m.key === "hang_clean")).toBe(false);
    // a page address can't be taken from another team
    const b = await getSettings(teamB, db);
    await expect(saveSettings(teamB, { schoolName: "B", slug: settings.slug, colorPrimary: "#000000", colorSecondary: "#ffffff", publicOn: true }, db)).rejects.toBeInstanceOf(ProspectError);
    expect((await getSettings(teamB, db)).slug).toBe(b.slug);
  });
});

describe("publishing and consent", () => {
  it("a new profile is unpublished with every group off", async () => {
    const { ensureProfile } = await P();
    const profile = await ensureProfile(teamA, sam, db);
    expect(profile).toMatchObject({ published: false, showMeasurables: false, showGrades: false, showHighlights: false, publishedMetricIds: [] });
  });

  it("refuses to publish without consent, even with the page on", async () => {
    const { saveSettings, getSettings, setPublished, setGroup, ProspectError } = await P();
    const s = await getSettings(teamA, db);
    await saveSettings(teamA, { schoolName: "Demo High", slug: s.slug, colorPrimary: "#1d3557", colorSecondary: "#e1b235", publicOn: true }, db);
    await expect(setPublished(teamA, sam, true, db)).rejects.toBeInstanceOf(ProspectError);
    // switches can be set up ahead of time, and still show nothing
    await setGroup(teamA, sam, "highlights", true, db);
    const { settingsBySlug, publicProfileByToken, publicCards } = await PUB();
    const settings = (await settingsBySlug(s.slug, db))!;
    const [profile] = await db.select().from(prospectProfiles).where(eq(prospectProfiles.playerId, sam));
    expect(profile!.published).toBe(false);
    expect(await publicProfileByToken(settings, profile!.token, db)).toBeNull();
    expect(await publicCards(settings, db)).toEqual([]);
  });

  it("a requested consent doesn't count until the guardian gives it", async () => {
    const { requestConsent, setPublished, grantConsentByToken, consentByToken, listConsents, ProspectError } = await P();
    const token = await requestConsent(teamA, sam, coach, db);
    await expect(setPublished(teamA, sam, true, db)).rejects.toBeInstanceOf(ProspectError);
    expect((await consentByToken(token, db))?.playerName).toBe("Sam K");
    expect(await consentByToken("not-a-real-token-at-all-0000", db)).toBeNull();
    expect(await grantConsentByToken(token, "P", db)).toBe(false);
    expect(await grantConsentByToken(token, "Pat Keller", db)).toBe(true);
    const [row] = await listConsents(teamA, sam, db);
    expect(row).toMatchObject({ method: "guardian_link", guardianName: "Pat Keller", requestedByName: "Coach P" });
    expect(row!.grantedAt).toBeInstanceOf(Date);
    await setPublished(teamA, sam, true, db);
  });

  it("shows a published profile with only the groups switched on, and nothing about the guardian", async () => {
    const { saveProfile, getSettings, setGroup } = await P();
    const { addHighlight } = await X();
    await saveProfile(teamA, sam, { displayName: "Sam Keller", heightIn: 74, weightLb: 190, bio: "Two-year starter." }, db);
    await db.update(players).set({ classYear: 2028 }).where(eq(players.id, sam)); // the roster owns the class year
    await addHighlight(teamA, sam, { title: "Junior season", url: "hudl.com/video/3/1/abc" }, db);
    const { settingsBySlug, publicProfileByToken, publicCards } = await PUB();
    const settings = (await settingsBySlug((await getSettings(teamA, db)).slug, db))!;
    const [profile] = await db.select().from(prospectProfiles).where(eq(prospectProfiles.playerId, sam));
    const pub = (await publicProfileByToken(settings, profile!.token, db))!;
    expect(pub).toMatchObject({ name: "Sam Keller", gradYear: 2028, height: "6'2\"", weightLb: 190, school: "Demo High" });
    expect(pub.highlights).toEqual([{ title: "Junior season", url: "https://hudl.com/video/3/1/abc" }]);
    expect(pub.measurables).toBeUndefined();
    expect(pub.grades).toBeUndefined();
    expect(JSON.stringify(pub)).not.toContain("Pat Keller");
    await setGroup(teamA, sam, "highlights", false, db);
    expect((await publicProfileByToken(settings, profile!.token, db))!.highlights).toBeUndefined();
    await setGroup(teamA, sam, "highlights", true, db);
    // the players page lists him, and only him
    expect((await publicCards(settings, db)).map((c) => c.name)).toEqual(["Sam Keller"]);
    // the token only works under its own team's page
    const { saveSettings } = await P();
    const b = await getSettings(teamB, db);
    await saveSettings(teamB, { schoolName: "B High", slug: b.slug, colorPrimary: "#000000", colorSecondary: "#ffffff", publicOn: true }, db);
    expect(await publicProfileByToken((await settingsBySlug(b.slug, db))!, profile!.token, db)).toBeNull();
  });

  it("withdrawing consent takes the profile down at once, and it can't be published again", async () => {
    const { revokeConsentByToken, setPublished, getSettings, listConsents, ProspectError } = await P();
    const { settingsBySlug, publicProfileByToken, publicCards } = await PUB();
    const settings = (await settingsBySlug((await getSettings(teamA, db)).slug, db))!;
    const [profile] = await db.select().from(prospectProfiles).where(eq(prospectProfiles.playerId, sam));
    const [consent] = await listConsents(teamA, sam, db);
    expect(await revokeConsentByToken(consent!.token!, db)).toBe(true);
    const [after] = await db.select().from(prospectProfiles).where(eq(prospectProfiles.playerId, sam));
    expect(after!.published).toBe(false);
    expect(await publicProfileByToken(settings, profile!.token, db)).toBeNull();
    expect(await publicCards(settings, db)).toEqual([]);
    await expect(setPublished(teamA, sam, true, db)).rejects.toBeInstanceOf(ProspectError);
    expect((await listConsents(teamA, sam, db))[0]).toMatchObject({ revokedBy: "guardian" });
  });

  it("a profile published in the database without consent still isn't public", async () => {
    // as if a bug or a manual edit set the flag: the read side checks consent again
    const { getSettings } = await P();
    const { settingsBySlug, publicProfileByToken } = await PUB();
    await db.update(prospectProfiles).set({ published: true }).where(eq(prospectProfiles.playerId, sam));
    const settings = (await settingsBySlug((await getSettings(teamA, db)).slug, db))!;
    const [profile] = await db.select().from(prospectProfiles).where(eq(prospectProfiles.playerId, sam));
    expect(await publicProfileByToken(settings, profile!.token, db)).toBeNull();
    await db.update(prospectProfiles).set({ published: false }).where(eq(prospectProfiles.playerId, sam));
  });

  it("staff can record a signed form; the record says who and when; a coach can withdraw it", async () => {
    const { recordConsent, setPublished, revokeConsent, listConsents, ProspectError, getSettings } = await P();
    await expect(recordConsent(teamA, sam, " ", coach, db)).rejects.toBeInstanceOf(ProspectError);
    await recordConsent(teamA, sam, "Pat Keller", coach, db);
    const [row] = await listConsents(teamA, sam, db);
    expect(row).toMatchObject({ method: "recorded_by_staff", guardianName: "Pat Keller", requestedBy: coach.id, token: null });
    await setPublished(teamA, sam, true, db);
    // turning the team's page off hides everything without touching profiles
    const { saveSettings } = await P();
    const s = await getSettings(teamA, db);
    await saveSettings(teamA, { schoolName: "Demo High", slug: s.slug, colorPrimary: s.colorPrimary, colorSecondary: s.colorSecondary, publicOn: false }, db);
    const { settingsBySlug } = await PUB();
    expect(await settingsBySlug(s.slug, db)).toBeNull();
    await saveSettings(teamA, { schoolName: "Demo High", slug: s.slug, colorPrimary: s.colorPrimary, colorSecondary: s.colorSecondary, publicOn: true }, db);
    // another team's coach can't withdraw or publish for this player
    await revokeConsent(teamB, sam, "Coach B", db);
    expect((await listConsents(teamA, sam, db))[0]!.revokedAt).toBeNull();
    await expect(setPublished(teamB, sam, true, db)).rejects.toBeInstanceOf(ProspectError);
    await expect(recordConsent(teamB, sam, "Pat Keller", coach, db)).rejects.toBeInstanceOf(ProspectError);
  });

  it("a player taken off the roster stops being public", async () => {
    const { getSettings } = await P();
    const { settingsBySlug, publicProfileByToken } = await PUB();
    const settings = (await settingsBySlug((await getSettings(teamA, db)).slug, db))!;
    const [profile] = await db.select().from(prospectProfiles).where(eq(prospectProfiles.playerId, sam));
    expect(await publicProfileByToken(settings, profile!.token, db)).not.toBeNull();
    await db.update(players).set({ active: false }).where(eq(players.id, sam));
    expect(await publicProfileByToken(settings, profile!.token, db)).toBeNull();
    await db.update(players).set({ active: true }).where(eq(players.id, sam));
  });
});

describe("plans and workouts", () => {
  it("keeps plans and workouts inside the team", async () => {
    const { createPlan, listPlans, logWorkout, listWorkouts, deleteWorkout, deletePlan } = await T();
    const { listMetrics, ProspectError } = await P();
    const metricsA = await listMetrics(teamA, {}, db);
    const bench = metricsA.find((m) => m.key === "bench")!;
    const forty = metricsA.find((m) => m.key === "forty")!;
    const benchB = (await listMetrics(teamB, {}, db)).find((m) => m.key === "bench")!;
    const planId = await createPlan(
      teamA,
      sam,
      { kind: "strength", name: "Offseason strength", notes: "", startsOn: day(-30), endsOn: null, items: [{ exercise: "", metricId: bench.id, sets: 5, reps: 5, target: "225 lb" }, { exercise: "Pull-ups", metricId: benchB.id, sets: 3, reps: 10, target: "" }] },
      coach.id,
      db,
    );
    const [plan] = await listPlans(teamA, sam, undefined, db);
    // another team's measurable is dropped from the link, the exercise is kept
    expect(plan!.items).toEqual([
      { exercise: "Bench press", metricId: bench.id, sets: 5, reps: 5, target: "225 lb" },
      { exercise: "Pull-ups", metricId: null, sets: 3, reps: 10, target: "" },
    ]);
    // team B can't write a plan or a workout for team A's player, or see his
    await expect(createPlan(teamB, sam, { kind: "strength", name: "x", notes: "", items: [], startsOn: null, endsOn: null }, coach.id, db)).rejects.toBeInstanceOf(ProspectError);
    await expect(logWorkout(teamB, sam, { kind: "strength", performedOn: day(), planId: null, notes: "", results: [{ metricId: null, exercise: "Bench", value: 200, sets: 1, reps: 1 }] }, { role: "staff", userId: coach.id, name: "Coach P" }, db)).rejects.toBeInstanceOf(ProspectError);
    expect(await listPlans(teamB, sam, undefined, db)).toEqual([]);

    const first = await logWorkout(teamA, sam, { kind: "strength", performedOn: day(-20), planId, notes: "Felt good", results: [{ metricId: bench.id, exercise: "", value: 185, sets: 5, reps: 5 }, { metricId: forty.id, exercise: "", value: 4.9, sets: null, reps: null }, { metricId: null, exercise: "", value: 10, sets: null, reps: null }] }, { role: "player", userId: null, name: "Sam K" }, db);
    const [w] = await listWorkouts(teamA, sam, {}, db);
    expect(w).toMatchObject({ id: first, planId, loggedByRole: "player" });
    // the 40 is a speed measurable: in a strength workout it is kept as a name, not as the measurable; the nameless row is dropped
    expect(w!.results.map((r) => [r.exercise, r.metricId, r.source, r.verifiedAt])).toEqual([
      ["Bench press", bench.id, "player", null],
      ["40-yard dash", null, "player", null],
    ]);
    expect(await listWorkouts(teamB, sam, {}, db)).toEqual([]);
    // nothing in the future, nothing empty
    await expect(logWorkout(teamA, sam, { kind: "strength", performedOn: day(5), planId: null, notes: "", results: [{ metricId: bench.id, exercise: "", value: 1, sets: null, reps: null }] }, { role: "player", userId: null, name: "Sam K" }, db)).rejects.toBeInstanceOf(ProspectError);
    await expect(logWorkout(teamA, sam, { kind: "strength", performedOn: day(), planId: null, notes: "", results: [] }, { role: "player", userId: null, name: "Sam K" }, db)).rejects.toBeInstanceOf(ProspectError);
    // another team can't delete it
    await deleteWorkout(teamB, first, db);
    await deletePlan(teamB, planId, db);
    expect((await listWorkouts(teamA, sam, {}, db)).length).toBe(1);
    expect((await listPlans(teamA, sam, undefined, db)).length).toBe(1);
    // deleting the plan keeps the workout and clears only its link
    await deletePlan(teamA, planId, db);
    const [kept] = await db.select().from(prospectWorkouts).where(eq(prospectWorkouts.id, first));
    expect(kept).toMatchObject({ planId: null, teamId: teamA });
  });

  it("Postgres itself refuses a row that points at another team's player", async () => {
    await expect(db.insert(prospectPlans).values({ teamId: teamB, playerId: sam, kind: "speed", name: "cross-team" })).rejects.toThrow();
    await expect(db.insert(prospectHighlights).values({ teamId: teamB, playerId: sam, title: "x", url: "https://hudl.com/x" })).rejects.toThrow();
    await expect(db.insert(prospectProfiles).values({ teamId: teamB, playerId: eli, token: `cross-${stamp}` })).rejects.toThrow();
  });

  it("builds progress per measurable and keeps verified numbers marked", async () => {
    const { logWorkout, metricSeries } = await T();
    const { listMetrics } = await P();
    const bench = (await listMetrics(teamA, {}, db)).find((m) => m.key === "bench")!;
    await logWorkout(teamA, sam, { kind: "strength", performedOn: day(-2), planId: null, notes: "", results: [{ metricId: bench.id, exercise: "", value: 205, sets: 1, reps: 1 }] }, { role: "trainer", userId: trainerId, name: "Dana Ruiz", verify: { name: "Dana Ruiz", organization: "Peak Speed" } }, db);
    const series = await metricSeries(teamA, sam, undefined, db);
    expect(series).toHaveLength(1);
    expect(series[0]!.points.map((p) => [p.value, p.source, p.verified, p.verifiedBy ?? null])).toEqual([
      [185, "player", false, null],
      [205, "trainer", true, "Dana Ruiz"],
    ]);
    expect(await metricSeries(teamA, sam, ["speed"], db)).toEqual([]);
    expect(await metricSeries(teamB, sam, undefined, db)).toEqual([]);
  });
});

describe("trainers", () => {
  let invite: string;
  let grantId: string;

  it("a grant is for one player on the coach's own team, and names what it covers", async () => {
    const { createGrant, listGrants, grantByInvite } = await G();
    const { ProspectError } = await P();
    const input = { trainerName: "Dana Ruiz", organization: "Peak Speed", scopes: ["speed", "grades"], canLog: true, canVerify: true, expiresOn: day(30) };
    await expect(createGrant(teamB, sam, input, coach.id, db)).rejects.toBeInstanceOf(ProspectError);
    await expect(createGrant(teamA, sam, { ...input, scopes: ["grades"] }, coach.id, db)).rejects.toBeInstanceOf(ProspectError);
    invite = await createGrant(teamA, sam, input, coach.id, db);
    const [grant] = await listGrants(teamA, sam, db);
    expect(grant).toMatchObject({ scopes: ["speed"], userId: null, canVerify: true });
    expect((await grantByInvite(invite, db))?.playerName).toBe("Sam K");
    expect(await listGrants(teamB, sam, db)).toEqual([]);
  });

  it("the invite works once, for the trainer who accepts it", async () => {
    const { acceptGrant, grantsForTrainer, grantByInvite, trainerGrant } = await G();
    expect(await grantsForTrainer(trainerId, db)).toEqual([]);
    grantId = (await acceptGrant(invite, trainerId, db))!;
    expect(grantId).toBeTruthy();
    expect(await acceptGrant(invite, otherTrainerId, db)).toBeNull();
    expect(await grantByInvite(invite, db)).toBeNull();
    expect((await grantsForTrainer(trainerId, db)).map((g) => g.playerName)).toEqual(["Sam K"]);
    // another trainer can't open this grant; this trainer can't reach another player
    expect(await trainerGrant(grantId, otherTrainerId, db)).toBeNull();
    expect(await grantsForTrainer(otherTrainerId, db)).toEqual([]);
    expect((await trainerGrant(grantId, trainerId, db))?.grant.playerId).toBe(sam);
  });

  it("covers only the data it names, and only the rights given", async () => {
    const { trainerGrant, trainerMay } = await G();
    const { grant } = (await trainerGrant(grantId, trainerId, db))!;
    expect(trainerMay(grant, trainerId, "view", "speed")).toBe(true);
    expect(trainerMay(grant, trainerId, "log", "speed")).toBe(true);
    expect(trainerMay(grant, trainerId, "verify", "speed")).toBe(true);
    expect(trainerMay(grant, trainerId, "view", "strength")).toBe(false);
    expect(trainerMay(grant, trainerId, "verify", "strength")).toBe(false);
    expect(trainerMay(grant, otherTrainerId, "view", "speed")).toBe(false);
  });

  it("verifies a number with who and when, only for the granted player", async () => {
    const { logWorkout, verifyResult, resultCategory, metricSeries } = await T();
    const { listMetrics } = await P();
    const forty = (await listMetrics(teamA, {}, db)).find((m) => m.key === "forty")!;
    const workoutId = await logWorkout(teamA, sam, { kind: "speed", performedOn: day(-1), planId: null, notes: "", results: [{ metricId: forty.id, exercise: "", value: 4.81, sets: null, reps: null }, { metricId: null, exercise: "Sled pushes", value: null, sets: 6, reps: null }] }, { role: "player", userId: null, name: "Sam K" }, db);
    const results = await db.select().from(prospectResults).where(eq(prospectResults.workoutId, workoutId));
    const timed = results.find((r) => r.value !== null)!;
    const untimed = results.find((r) => r.value === null)!;
    expect(await resultCategory(teamA, sam, timed.id, db)).toBe("speed");
    // a result with no number can't be verified
    expect(await resultCategory(teamA, sam, untimed.id, db)).toBeNull();
    // not through another player or another team
    expect(await resultCategory(teamA, eli, timed.id, db)).toBeNull();
    expect(await verifyResult(teamA, eli, timed.id, { userId: trainerId, name: "Dana Ruiz", organization: "Peak Speed" }, db)).toBe(false);
    expect(await verifyResult(teamB, sam, timed.id, { userId: trainerId, name: "Dana Ruiz", organization: "Peak Speed" }, db)).toBe(false);
    expect(await verifyResult(teamA, sam, timed.id, { userId: trainerId, name: "Dana Ruiz", organization: "Peak Speed" }, db)).toBe(true);
    const [after] = await db.select().from(prospectResults).where(eq(prospectResults.id, timed.id));
    expect(after).toMatchObject({ source: "player", verifiedBy: trainerId, verifiedByName: "Dana Ruiz", verifiedByOrg: "Peak Speed" });
    expect(after!.verifiedAt).toBeInstanceOf(Date);
    const [series] = await metricSeries(teamA, sam, ["speed"], db);
    expect(series!.points[0]).toMatchObject({ source: "player", verified: true, verifiedBy: "Dana Ruiz" });
  });

  it("ends when it expires, is revoked, or the player leaves the roster", async () => {
    const { trainerGrant, grantsForTrainer, revokeGrant } = await G();
    await db.update(prospectTrainerGrants).set({ expiresOn: day(-1) }).where(eq(prospectTrainerGrants.id, grantId));
    expect(await trainerGrant(grantId, trainerId, db)).toBeNull();
    await db.update(prospectTrainerGrants).set({ expiresOn: null }).where(eq(prospectTrainerGrants.id, grantId));
    await db.update(players).set({ active: false }).where(eq(players.id, sam));
    expect(await grantsForTrainer(trainerId, db)).toEqual([]);
    await db.update(players).set({ active: true }).where(eq(players.id, sam));
    expect(await trainerGrant(grantId, trainerId, db)).not.toBeNull();
    // another team's coach can't revoke it
    await revokeGrant(teamB, grantId, db);
    expect(await trainerGrant(grantId, trainerId, db)).not.toBeNull();
    await revokeGrant(teamA, grantId, db);
    expect(await trainerGrant(grantId, trainerId, db)).toBeNull();
    expect(await grantsForTrainer(trainerId, db)).toEqual([]);
  });
});

describe("quiz grades from Install", () => {
  it("keeps the team's own playbook apart from the shared concept library, per player and per team", async () => {
    const { knowledgeGrades } = await import("@/shared/grades/server");
    expect(await knowledgeGrades(teamA, eli, db)).toEqual({ playbook: { credit: 0, total: 0 }, concepts: { credit: 0, total: 0 } });
    const [play] = await db.insert(plays).values({ teamId: teamA, name: "Trips Right 62 Smash" }).returning();
    const [session] = await db.insert(quizSessions).values({ teamId: teamA, playerId: eli, mode: "mixed", position: "QB", seed: 1, questions: [] }).returning();
    await db.insert(answers).values([
      { teamId: teamA, playerId: eli, sessionId: session!.id, playId: play!.id, questionId: "q1", quizType: "assignment", correct: true, responseMs: 900 },
      { teamId: teamA, playerId: eli, sessionId: session!.id, playId: play!.id, questionId: "q2", quizType: "assignment", correct: false, responseMs: 900 },
      // a drawn play that earned half credit
      { teamId: teamA, playerId: eli, sessionId: session!.id, playId: play!.id, questionId: "q3", quizType: "draw", correct: false, score: 0.5, responseMs: 900 },
    ]);
    const [own] = await db.insert(topics).values({ teamId: teamA, name: "Snap count", nameKey: `SNAP${stamp}` }).returning();
    const [lib] = await db.insert(topics).values({ teamId: teamA, name: "Cover 3", nameKey: `COVER3${stamp}`, libraryKey: "cover-3", libraryVersion: 1 }).returning();
    const q = async (topicId: string) => (await db.insert(questions).values({ teamId: teamA, topicId, format: "choice", prompt: "?", data: { choices: ["a", "b"], answer: 0 } as never, explanation: "", status: "approved" }).returning())[0]!.id;
    const [ownQ, libQ] = [await q(own!.id), await q(lib!.id)];
    await db.insert(attempts).values([
      { teamId: teamA, playerId: eli, questionId: ownQ, given: 0, correct: true, score: 1 },
      { teamId: teamA, playerId: eli, questionId: libQ, given: 0, correct: true, score: 1 },
      { teamId: teamA, playerId: eli, questionId: libQ, given: 1, correct: false, score: 0 },
      { teamId: teamA, playerId: eli, questionId: libQ, given: 0, correct: true, score: 1 },
    ]);
    expect(await knowledgeGrades(teamA, eli, db)).toEqual({ playbook: { credit: 2.5, total: 4 }, concepts: { credit: 2, total: 3 } });
    // nobody else's, and not through another team
    expect((await knowledgeGrades(teamA, sam, db)).playbook.total).toBe(0);
    expect(await knowledgeGrades(teamB, eli, db)).toEqual({ playbook: { credit: 0, total: 0 }, concepts: { credit: 0, total: 0 } });
  });
});

describe("highlights and camps", () => {
  it("takes Hudl links only, for the team's own players", async () => {
    const { addHighlight, listHighlights, removeHighlight } = await X();
    const { ProspectError } = await P();
    await expect(addHighlight(teamA, eli, { title: "x", url: "https://youtube.com/watch?v=1" }, db)).rejects.toBeInstanceOf(ProspectError);
    await expect(addHighlight(teamB, eli, { title: "x", url: "https://hudl.com/v/1" }, db)).rejects.toBeInstanceOf(ProspectError);
    await addHighlight(teamA, eli, { title: "", url: "https://www.hudl.com/v/1" }, db);
    const [h] = await listHighlights(teamA, eli, db);
    expect(h).toMatchObject({ title: "Highlights", url: "https://www.hudl.com/v/1" });
    expect(await listHighlights(teamB, eli, db)).toEqual([]);
    await removeHighlight(teamB, h!.id, db);
    expect((await listHighlights(teamA, eli, db)).length).toBe(1);
  });

  it("lists a team's camps in date order, upcoming first for players", async () => {
    const { addCamp, listCamps, removeCamp, updateCamp } = await X();
    const { ProspectError } = await P();
    const base = { host: "State U", location: "Boulder, CO", notes: "", endsOn: null };
    await addCamp(teamA, { ...base, name: "Past camp", startsOn: day(-10), registrationUrl: "" }, db);
    await addCamp(teamA, { ...base, name: "Summer camp", startsOn: day(40), endsOn: day(41), registrationUrl: "camps.example.edu/register" }, db);
    await addCamp(teamA, { ...base, name: "Spring camp", startsOn: day(20), registrationUrl: "" }, db);
    await expect(addCamp(teamA, { ...base, name: "Bad link", startsOn: day(5), registrationUrl: "javascript:alert(1)" }, db)).rejects.toBeInstanceOf(ProspectError);
    await expect(addCamp(teamA, { ...base, name: "", startsOn: day(5), registrationUrl: "" }, db)).rejects.toBeInstanceOf(ProspectError);
    expect((await listCamps(teamA, undefined, db)).map((c) => c.name)).toEqual(["Past camp", "Spring camp", "Summer camp"]);
    const upcoming = await listCamps(teamA, day(), db);
    expect(upcoming.map((c) => c.name)).toEqual(["Spring camp", "Summer camp"]);
    expect(upcoming[1]!.registrationUrl).toBe("https://camps.example.edu/register");
    expect(await listCamps(teamB, undefined, db)).toEqual([]);
    await removeCamp(teamB, upcoming[0]!.id, db);
    await updateCamp(teamB, upcoming[0]!.id, { ...base, name: "Hijacked", startsOn: day(20), registrationUrl: "" }, db);
    expect((await listCamps(teamA, day(), db))[0]!.name).toBe("Spring camp");
  });
});

describe("deleting a player", () => {
  it("removes everything Prospect holds about them", async () => {
    const { deletePlayer } = await import("@/shared/roster/server");
    const count = async () => {
      const tables = [prospectProfiles, prospectConsents, prospectWorkouts, prospectResults, prospectTrainerGrants, prospectHighlights] as const;
      let n = 0;
      for (const t of tables) n += (await db.select().from(t).where(and(eq(t.teamId, teamA), eq(t.playerId, sam)))).length;
      return n;
    };
    expect(await count()).toBeGreaterThan(5);
    await deletePlayer(teamA, sam, db);
    expect(await count()).toBe(0);
    expect(bo).toBeTruthy();
  });
});
