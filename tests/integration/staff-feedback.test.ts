/**
 * From testing with a real staff: media that belongs to a play, idle time kept
 * apart from time spent, and coordinator questions going to the right side.
 */
import { and, eq } from "drizzle-orm";
import type { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { createDb, type Db } from "@/db";
import { players, plays, users } from "@/db/schema";
import { teachMedia } from "@/db/teach-schema";
import { playerActivity } from "@/shared/db/usage-schema";

let db: Db;
let pool: Pool;
let coachId: string;
let teamA: string;
let teamB: string;
const stamp = Date.now().toString(36);

beforeAll(async () => {
  process.env.DATABASE_URL = inject("dbUrl");
  ({ db, pool } = createDb(inject("dbUrl")));
  const [u] = await db.insert(users).values({ name: "Coach", email: `fb${stamp}@x.test` }).returning();
  coachId = u!.id;
  const { createTeam } = await import("@/server/teams");
  teamA = (await createTeam(db, coachId, "Feedback A", "high_school")).id;
  teamB = (await createTeam(db, coachId, "Feedback B", "high_school")).id;
});
afterAll(async () => {
  await pool?.end();
});

describe("pictures and video on a play", () => {
  it("attaches a signal or how-to clip to one of the team's own plays, with no topic needed", async () => {
    const { startTeachMedia, listTeachMedia } = await import("@/server/teach-media");
    const [play] = await db.insert(plays).values({ teamId: teamA, name: "Trips Right 62 Smash" }).returning();
    const [theirs] = await db.insert(plays).values({ teamId: teamB, name: "Their play" }).returning();
    const base = { caption: "Trips Right 62 Smash", topicId: null, contentType: "video/mp4", bytes: 1000 };
    const signal = await startTeachMedia(teamA, { ...base, title: "Smash signal", purpose: "signal", playId: play!.id }, coachId, db);
    // a how-to clip on a play needs no topic
    const howTo = await startTeachMedia(teamA, { ...base, title: "How we run Smash", purpose: "concept", playId: play!.id }, coachId, db);
    // another team's play is refused; a concept with neither a play nor a topic still is
    await expect(startTeachMedia(teamA, { ...base, title: "x", purpose: "signal", playId: theirs!.id }, coachId, db)).rejects.toThrow(/Play not found/);
    await expect(startTeachMedia(teamA, { ...base, title: "x", purpose: "concept" }, coachId, db)).rejects.toThrow(/topic/i);
    await db.update(teachMedia).set({ status: "ready" }).where(eq(teachMedia.teamId, teamA));
    const onPlay = await listTeachMedia(teamA, { playId: play!.id }, db);
    expect(onPlay.map((m) => [m.item.id, m.item.purpose, m.play])).toEqual([
      [signal.id, "signal", "Trips Right 62 Smash"],
      [howTo.id, "concept", "Trips Right 62 Smash"],
    ]);
    expect(await listTeachMedia(teamB, { playId: play!.id }, db)).toEqual([]);
    // Postgres refuses a row tying one team's media to another team's play
    await expect(db.insert(teachMedia).values({ teamId: teamB, kind: "video", purpose: "signal", title: "cross", contentType: "video/mp4", playId: play!.id })).rejects.toThrow();
    // deleting the play takes its media with it
    await db.delete(plays).where(eq(plays.id, play!.id));
    expect(await db.select().from(teachMedia).where(eq(teachMedia.teamId, teamA))).toEqual([]);
  });
});

describe("idle time", () => {
  it("keeps idle beats out of time spent, and doesn't move 'last in'", async () => {
    const { recordActivity, usageByPlayer } = await import("@/shared/usage/server");
    const [p] = await db.insert(players).values({ teamId: teamA, name: "Sam K" }).returning();
    const visit = crypto.randomUUID();
    await recordActivity(teamA, p!.id, visit, "lesson", "", 15, db);
    await recordActivity(teamA, p!.id, visit, "lesson", "", 15, db);
    const [before] = await db.select().from(playerActivity).where(eq(playerActivity.id, visit));
    await new Promise((r) => setTimeout(r, 20));
    await recordActivity(teamA, p!.id, visit, "lesson", "", 15, db, true);
    await recordActivity(teamA, p!.id, visit, "lesson", "", 15, db, true);
    const [after] = await db.select().from(playerActivity).where(eq(playerActivity.id, visit));
    expect(after).toMatchObject({ seconds: 30, idleSeconds: 30 });
    expect(after!.lastAt.getTime()).toBe(before!.lastAt.getTime());
    // a visit that starts idle counts nothing as spent
    await recordActivity(teamA, p!.id, crypto.randomUUID(), "home", "", 15, db, true);
    const rows = (await usageByPlayer(teamA, 7, db)).filter((r) => r.playerId === p!.id);
    expect(Object.fromEntries(rows.map((r) => [r.kind, [r.seconds, r.idleSeconds]]))).toEqual({ lesson: [30, 30], home: [0, 15] });
    expect(await db.select().from(playerActivity).where(and(eq(playerActivity.teamId, teamB), eq(playerActivity.playerId, p!.id)))).toEqual([]);
  });

  it("decides idle from two minutes without a sign of the player, unless a video is playing", async () => {
    const { isIdle, IDLE_AFTER_SECONDS } = await import("@/app/study/usage");
    const t = 1_000_000_000;
    expect(IDLE_AFTER_SECONDS).toBe(120);
    expect(isIdle(t + 119_000, t, false)).toBe(false);
    expect(isIdle(t + 120_000, t, false)).toBe(true);
    expect(isIdle(t + 600_000, t, true)).toBe(false);
  });
});

describe("questions to a coordinator", () => {
  it("go to the coordinator for the player's side, then the Coordinator role, then the head coach", async () => {
    const { coordinatorFor } = await import("@/server/messages");
    const none = new Set<string>();
    const oc = { role: "coach" };
    // an assistant who ticked Offensive Coordinator gets offense and specialists, not defense
    expect(coordinatorFor("QB", oc, ["OC", "QB"], new Set(["OC", "QB"]))).toBe(true);
    expect(coordinatorFor("LB", oc, ["OC"], new Set(["OC"]))).toBe(false);
    expect(coordinatorFor("SP", oc, ["OC"], new Set(["OC"]))).toBe(true);
    expect(coordinatorFor("LB", { role: "coach" }, ["DC"], new Set(["OC", "DC"]))).toBe(true);
    // the Coordinator role with nothing ticked still gets them all
    expect(coordinatorFor("LB", { role: "coordinator" }, [], new Set(["__coordinator_role"]))).toBe(true);
    // a position coach who ticked neither doesn't
    expect(coordinatorFor("QB", { role: "coach" }, ["QB"], new Set(["QB"]))).toBe(false);
    // nobody coordinates that side: the head coach answers, unless someone has the Coordinator role
    expect(coordinatorFor("LB", { role: "owner" }, [], new Set(["OC"]))).toBe(true);
    expect(coordinatorFor("QB", { role: "owner" }, [], new Set(["OC"]))).toBe(false);
    expect(coordinatorFor("LB", { role: "owner" }, [], new Set(["OC", "__coordinator_role"]))).toBe(false);
    expect(coordinatorFor("QB", { role: "owner" }, [], none)).toBe(true);
  });

  it("lets a coach tick a coordinator's side alongside position groups, and nothing else", async () => {
    const { setCoachGroups, coachGroups } = await import("@/server/messages");
    await setCoachGroups(teamA, coachId, ["OC", "QB", "HEAD", "DC", "nonsense"], db);
    expect((await coachGroups(teamA, db))[coachId]!.sort()).toEqual(["DC", "OC", "QB"]);
    expect((await coachGroups(teamB, db))[coachId]).toBeUndefined();
  });

  it("sends a question to the coach the player picked and the head coach, never to another group's coach", async () => {
    const { forCoach } = await import("@/server/messages");
    const staff = [
      { userId: "head", role: "owner", groups: [] },
      { userId: "qb", role: "coach", groups: ["QB"] },
      { userId: "oc", role: "coach", groups: ["OC"] },
      { userId: "db", role: "coach", groups: ["DB"] },
      { userId: "dc", role: "coach", groups: ["DC"] },
    ];
    const ask = (toRole: string) => ({ kind: "question", positionGroup: "QB", toRole });
    expect(["head", "qb", "oc", "db", "dc"].filter((id) => forCoach(ask("position_coach"), id, staff))).toEqual(["head", "qb"]);
    expect(["head", "qb", "oc", "db", "dc"].filter((id) => forCoach(ask("coordinator"), id, staff))).toEqual(["head", "oc"]);
    // to the head coach: the position coach is the second adult
    expect(["head", "qb", "oc", "db", "dc"].filter((id) => forCoach(ask("head_coach"), id, staff))).toEqual(["head", "qb"]);
  });
});

describe("questions shared with the team", () => {
  it("a shared question can be read by teammates but written in only by the asker; a private one stays private", async () => {
    const m = await import("@/server/messages");
    const mk = async (name: string, positions: string[]) => (await db.insert(players).values({ teamId: teamA, name, positions }).returning())[0]!;
    const asker = await mk("Asker", ["QB"]);
    const mate = await mk("Mate", ["LB"]);
    const [outsider] = await db.insert(players).values({ teamId: teamB, name: "Other team", positions: ["QB"] }).returning();
    const ref = (p: typeof asker) => ({ id: p.id, name: p.name, positions: p.positions });
    const shared = await m.startQuestion(teamA, ref(asker), { to: "position_coach", aboutKind: "general", aboutId: null, body: "Do I read the end or the backer?", shared: true }, db);
    const priv = await m.startQuestion(teamA, ref(asker), { to: "position_coach", aboutKind: "general", aboutId: null, body: "Private one" }, db);
    // the teammate sees the shared one, read-only, and not the private one
    const list = await m.playerThreads(teamA, ref(mate), db);
    expect(list.filter((t) => t.thread.kind === "question").map((t) => [t.thread.id, t.mine])).toEqual([[shared, false]]);
    const view = await m.threadForPlayer(teamA, ref(mate), shared, db);
    expect(view).toMatchObject({ canWrite: false });
    expect(view!.messages[0]!.body).toBe("Do I read the end or the backer?");
    expect(await m.threadForPlayer(teamA, ref(mate), priv, db)).toBeNull();
    await expect(m.postAsPlayer(teamA, ref(mate), shared, "me too", db)).rejects.toThrow(/Only the player who asked/);
    // it never counts as something waiting on the teammate
    expect(await m.playerUnread(teamA, ref(mate), db)).toBe(0);
    // the asker can still write; another team's player sees nothing
    await m.postAsPlayer(teamA, ref(asker), shared, "Thanks coach", db);
    expect((await m.threadForPlayer(teamA, ref(asker), shared, db))!.canWrite).toBe(true);
    expect(await m.threadForPlayer(teamB, ref(outsider!), shared, db)).toBeNull();
    // a coach stops sharing: it disappears for the teammate; another team can't change it
    await m.setThreadShared(teamB, shared, false, db);
    expect(await m.threadForPlayer(teamA, ref(mate), shared, db)).not.toBeNull();
    await m.setThreadShared(teamA, shared, false, db);
    expect(await m.threadForPlayer(teamA, ref(mate), shared, db)).toBeNull();
  });
});
