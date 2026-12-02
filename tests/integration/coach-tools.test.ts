/**
 * Coach tools on a real Postgres: assistant coaches, deleting player data,
 * AI spending and budgets, install-only focus, game-ready and study set
 * progress, bringing work over from another team, and shared learning.
 */
import { eq } from "drizzle-orm";
import type { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { createDb, type Db } from "@/db";
import { players, studySets, teams, users } from "@/db/schema";
import { gaps, lessons, questions, topics } from "@/db/teach-schema";

let db: Db;
let pool: Pool;
let ownerId: string;
let otherId: string;

beforeAll(async () => {
  process.env.DATABASE_URL = inject("dbUrl");
  ({ db, pool } = createDb(inject("dbUrl")));
  const stamp = Date.now();
  const [u] = await db.insert(users).values({ name: "Head", email: `head${stamp}@x.test` }).returning();
  const [o] = await db.insert(users).values({ name: "Assistant", email: `asst${stamp}@x.test` }).returning();
  ownerId = u!.id;
  otherId = o!.id;
});
afterAll(async () => {
  await pool?.end();
});

const choice = (teamId: string, topicId: string, i: number, extra: Partial<typeof questions.$inferInsert> = {}) => ({
  teamId,
  topicId,
  format: "choice" as const,
  prompt: `Q${i}?`,
  data: { kind: "choice" as const, choices: [{ id: "a", text: "yes" }, { id: "b", text: "no" }], answer: "a" },
  explanation: "x",
  status: "approved" as const,
  sort: i,
  ...extra,
});

describe("coach tools", () => {
  it("adds an assistant coach through an invite link; only coaches can be removed", async () => {
    const { createTeam } = await import("@/server/teams");
    const c = await import("@/server/coaches");
    const t = await createTeam(db, ownerId, "Coaches", "youth");
    expect(await c.joinAsCoach("not-a-real-code", otherId, db)).toBeNull();
    const code = await c.newCoachInvite(t.id, db);
    expect(await c.joinAsCoach(code, otherId, db)).toBe(t.id);
    expect(await c.joinAsCoach(code, otherId, db)).toBe(t.id); // twice is fine
    expect((await c.listCoaches(t.id, db)).map((x) => x.role)).toEqual(["owner", "coach"]);
    const fresh = await c.newCoachInvite(t.id, db);
    expect(await c.joinAsCoach(code, otherId, db)).toBeNull(); // the old link stops working
    expect(fresh).not.toBe(code);
    await c.removeCoach(t.id, ownerId, db); // never the owner
    await c.removeCoach(t.id, otherId, db);
    expect((await c.listCoaches(t.id, db)).map((x) => x.role)).toEqual(["owner"]);
  });

  it("an invite link gives the role the head coach picked, never the head coach's own", async () => {
    const { createTeam } = await import("@/server/teams");
    const c = await import("@/server/coaches");
    const t = await createTeam(db, ownerId, "Invite roles", "youth");
    const code = await c.newCoachInvite(t.id, db, "coordinator");
    expect(await c.joinAsCoach(code, otherId, db)).toBe(t.id);
    expect((await c.listCoaches(t.id, db)).map((x) => x.role)).toEqual(["owner", "coordinator"]);
    await c.removeCoach(t.id, otherId, db);
    // a role the link can't give falls back to assistant coach
    const odd = await c.newCoachInvite(t.id, db, "owner" as never);
    expect(await c.joinAsCoach(odd, otherId, db)).toBe(t.id);
    expect((await c.listCoaches(t.id, db)).map((x) => x.role)).toEqual(["owner", "coach"]);
    expect(c.asInviteRole("viewer")).toBe("viewer");
    expect(c.asInviteRole("owner")).toBe("coach");
  });

  it("a coach's title is a label on their own team and changes nothing they can do", async () => {
    const { createTeam } = await import("@/server/teams");
    const c = await import("@/server/coaches");
    const t = await createTeam(db, ownerId, "Titles", "youth");
    const elsewhere = await createTeam(db, ownerId, "Titles elsewhere", "youth");
    await c.joinAsCoach(await c.newCoachInvite(t.id, db), otherId, db);
    await c.setCoachTitle(t.id, otherId, "  RB Coach  ", db);
    // another team can't set it
    await c.setCoachTitle(elsewhere.id, otherId, "Hijacked", db);
    const row = (await c.listCoaches(t.id, db)).find((x) => x.userId === otherId)!;
    expect(row).toMatchObject({ title: "RB Coach", role: "coach" });
    expect((await c.listCoaches(t.id, db)).find((x) => x.userId === ownerId)!.title).toBe("");
  });

  it("deletes a player and everything about them, only on their own team", async () => {
    const { createTeam } = await import("@/server/teams");
    const pd = await import("@/shared/roster/server");
    const svc = await import("@/teach/service");
    const t = await createTeam(db, ownerId, "Data", "youth");
    const u = await createTeam(db, ownerId, "Data 2", "youth");
    const [topic] = await db.insert(topics).values({ teamId: t.id, name: "Snap", nameKey: "SNAP" }).returning();
    const [q] = await db.insert(questions).values(choice(t.id, topic!.id, 0)).returning();
    const [p] = await db.insert(players).values({ teamId: t.id, name: "Kid", positions: ["QB"] }).returning();
    await svc.gradeAttempt({ teamId: t.id, playerId: p!.id, questionId: q!.id, given: "a", responseMs: 1, mode: "practice" }, db);
    await pd.deletePlayer(u.id, p!.id, db); // wrong team: nothing
    expect((await db.select().from(players).where(eq(players.id, p!.id))).length).toBe(1);
    await pd.deletePlayer(t.id, p!.id, db);
    expect((await db.select().from(players).where(eq(players.id, p!.id))).length).toBe(0);
    expect((await svc.mastery(t.id, db)).length).toBe(0); // answers went with them
    await db.insert(players).values([{ teamId: t.id, name: "A" }, { teamId: t.id, name: "B", active: false }]);
    expect(await pd.rosterCounts(t.id, db)).toEqual({ players: 2, removed: 1 });
    expect(await pd.deleteAllPlayers(t.id, db)).toBe(2);
  });

  it("roster: a spreadsheet, grades, a new season and restoring, each only on its own team", async () => {
    const { createTeam } = await import("@/server/teams");
    const r = await import("@/shared/roster/server");
    const t = await createTeam(db, ownerId, "Roster", "youth");
    const u = await createTeam(db, ownerId, "Roster 2", "youth");
    const fall = new Date("2026-10-15T12:00:00Z");
    const csv = "First,Last,#,Position,Grade,Email\nSamuel,Kowalski,12,X,8,sam@x.org\nJay,Ruiz,7,QB,12,\nBo,Lee,,RB,,";
    expect(await r.addPlayersFromCsv(t.id, csv, fall, db)).toEqual({ added: 3, alreadyOn: 0, error: null });
    expect(await r.addPlayersFromCsv(t.id, csv, fall, db)).toEqual({ added: 0, alreadyOn: 3, error: null }); // uploading again adds nobody
    const list = await r.listRoster(t.id, {}, db);
    expect(list.map((p) => [p.name, p.jersey, p.positions, p.classYear])).toEqual([
      ["Bo L", null, ["RB"], null],
      ["Jay R", "7", ["QB"], 2027],
      ["Samuel K", "12", ["X"], 2031],
    ]);
    const [bo, jay, sam] = list;
    await r.updatePlayer(t.id, bo!.id, { name: "Bo L", jersey: "#22", positions: "rb fb", grade: "Jr" }, fall, db);
    await r.updatePlayer(u.id, sam!.id, { name: "Hijacked", jersey: "1", positions: "", grade: "" }, fall, db); // wrong team: nothing
    expect(await r.rosterPlayer(t.id, bo!.id, {}, db)).toMatchObject({ jersey: "22", positions: ["RB", "FB"], classYear: 2028 });
    expect(await r.rosterPlayer(t.id, sam!.id, {}, db)).toMatchObject({ name: "Samuel K", classYear: 2031 });
    expect(await r.rosterPlayer(u.id, sam!.id, {}, db)).toBeNull();

    expect(await r.startSeason(u.id, [], db)).toBe(0); // another team's season touches nobody here
    expect(await r.startSeason(t.id, [bo!.id, sam!.id], db)).toBe(1); // the senior isn't coming back
    expect((await r.listRoster(t.id, {}, db)).map((p) => p.name)).toEqual(["Bo L", "Samuel K"]);
    expect(await r.rosterPlayer(t.id, jay!.id, { activeOnly: true }, db)).toBeNull();
    await r.restorePlayers(u.id, [jay!.id], db); // wrong team: nothing
    expect(await r.rosterPlayer(t.id, jay!.id, { activeOnly: true }, db)).toBeNull();
    await r.restorePlayers(t.id, [jay!.id], db);
    expect(await r.rosterPlayer(t.id, jay!.id, { activeOnly: true }, db)).not.toBeNull();

    // big rosters: links for the ticked players only, in one go; several off at once, only on this team
    const inv = await import("@/shared/roster/invites");
    expect(await inv.inviteEveryone(t.id, ownerId, fall, db, [bo!.id, jay!.id, "not-an-id"])).toBe(2);
    expect(await inv.inviteEveryone(t.id, ownerId, fall, db, [bo!.id])).toBe(0); // already has one
    expect(await inv.inviteEveryone(t.id, ownerId, fall, db, [])).toBe(0);
    expect([...(await inv.liveInvites(t.id, fall, db)).keys()].sort()).toEqual([bo!.id, jay!.id].sort());
    expect(await r.removePlayers(u.id, [bo!.id, jay!.id], db)).toBe(0);
    expect(await r.removePlayers(t.id, [bo!.id, jay!.id], db)).toBe(2);
    expect((await r.listRoster(t.id, {}, db)).map((p) => p.name)).toEqual(["Samuel K"]);
  });

  it("invite links: one live link per player, used once, only for that spot and team", async () => {
    const { createTeam } = await import("@/server/teams");
    const inv = await import("@/shared/roster/invites");
    const { claimSpot } = await import("@/shared/accounts/server");
    const t = await createTeam(db, ownerId, "Invites", "youth");
    const u = await createTeam(db, ownerId, "Invites 2", "youth");
    const [sam, jo, gone] = await db
      .insert(players)
      .values([
        { teamId: t.id, name: "Sam K" },
        { teamId: t.id, name: "Jo P" },
        { teamId: t.id, name: "Gone G", active: false },
      ])
      .returning();
    const now = new Date("2026-12-02T12:00:00Z");

    expect(await inv.createInvite(u.id, sam!.id, ownerId, now, db)).toBeNull(); // not that team's player
    expect(await inv.createInvite(t.id, gone!.id, ownerId, now, db)).toBeNull(); // removed
    const first = (await inv.createInvite(t.id, sam!.id, ownerId, now, db))!;
    expect(first.code).toMatch(/^[A-Za-z0-9_-]{24}$/);
    expect(first.expiresAt.toISOString()).toBe("2027-01-01T12:00:00.000Z");
    const second = (await inv.createInvite(t.id, sam!.id, ownerId, now, db))!;
    expect(await inv.inviteByCode(first.code, now, db)).toEqual({ ok: false, reason: "cancelled" }); // the old link stops working
    const open = await inv.inviteByCode(second.code, now, db);
    expect(open.ok && open.player.name).toBe("Sam K");
    expect(await inv.inviteByCode(second.code, new Date("2027-01-02T00:00:00Z"), db)).toEqual({ ok: false, reason: "expired" });
    expect(await inv.inviteByCode("not-a-real-code-at-all!!", now, db)).toEqual({ ok: false, reason: "unknown" });

    expect(await inv.inviteEveryone(t.id, ownerId, now, db)).toBe(1); // Jo only: Sam has a link, Gone is removed
    expect([...(await inv.liveInvites(t.id, now, db)).keys()].sort()).toEqual([sam!.id, jo!.id].sort());
    expect((await inv.liveInvites(u.id, now, db)).size).toBe(0);

    await inv.cancelInvites(u.id, [jo!.id], now, db); // another team can't cancel it
    expect((await inv.liveInvites(t.id, now, db)).has(jo!.id)).toBe(true);
    await inv.cancelInvites(t.id, [jo!.id], now, db);
    expect((await inv.liveInvites(t.id, now, db)).has(jo!.id)).toBe(false);

    // Sam claims with the link: it never works again, and the spot is taken
    const [kid] = await db.insert(users).values({ name: "Sam K", email: `samk${Date.now()}@x.test`, kind: "player" }).returning();
    expect(await claimSpot(t.id, sam!.id, kid!.id, db)).toBe(true);
    expect(await inv.inviteByCode(second.code, now, db)).toEqual({ ok: false, reason: "claimed" });
    expect(await inv.markInviteUsed(second.id, now, db)).toBe(true);
    expect(await inv.markInviteUsed(second.id, now, db)).toBe(false);
    expect(await inv.inviteByCode(second.code, now, db)).toEqual({ ok: false, reason: "used" });
    expect(await inv.createInvite(t.id, sam!.id, ownerId, now, db)).toBeNull(); // has an account: no new link
  });

  it("one account across teams: class year carries to a new team, a player's reclass changes only current teams", async () => {
    const { createTeam } = await import("@/server/teams");
    const r = await import("@/shared/roster/server");
    const { claimSpot, guardianHasPlayerAccount } = await import("@/shared/accounts/server");
    const youth = await createTeam(db, ownerId, "Youth", "youth");
    const high = await createTeam(db, ownerId, "High", "high_school");
    const club = await createTeam(db, ownerId, "Club", "youth");
    const stamp = Date.now();
    const [kid] = await db.insert(users).values({ name: "Ty B", email: `tyb${stamp}@x.test`, kind: "player", guardianEmail: `parent${stamp}@x.test` }).returning();
    expect(await guardianHasPlayerAccount(`  PARENT${stamp}@x.test `, db)).toBe(true);
    expect(await guardianHasPlayerAccount(`other${stamp}@x.test`, db)).toBe(false);

    const [old] = await db.insert(players).values({ teamId: youth.id, name: "Ty B", classYear: 2030 }).returning();
    expect(await claimSpot(youth.id, old!.id, kid!.id, db)).toBe(true);
    // the high school left it blank: it takes the youth team's year
    const [hs] = await db.insert(players).values({ teamId: high.id, name: "Ty B" }).returning();
    expect(await claimSpot(high.id, hs!.id, kid!.id, db)).toBe(true);
    expect((await r.rosterPlayer(high.id, hs!.id, {}, db))!.classYear).toBe(2030);
    // the club coach already set one: theirs stays
    const [cl] = await db.insert(players).values({ teamId: club.id, name: "Ty B", classYear: 2031 }).returning();
    expect(await claimSpot(club.id, cl!.id, kid!.id, db)).toBe(true);
    expect((await r.rosterPlayer(club.id, cl!.id, {}, db))!.classYear).toBe(2031);

    // he leaves the youth team, then reclasses himself: current teams change, the youth team's history doesn't
    await r.removePlayer(youth.id, old!.id, db);
    const fall = new Date("2026-10-15T12:00:00Z");
    expect(await r.setOwnClassYear(kid!.id, "2099", fall, db)).toBeNull();
    expect(await r.setOwnClassYear(kid!.id, "2026", fall, db)).toBeNull(); // already graduated
    const changed = await r.setOwnClassYear(kid!.id, "2031", fall, db);
    expect(changed!.map((c) => c.teamId).sort()).toEqual([high.id, club.id].sort());
    expect((await r.rosterPlayer(high.id, hs!.id, {}, db))!.classYear).toBe(2031);
    expect((await r.rosterPlayer(youth.id, old!.id, {}, db))!.classYear).toBe(2030);
  });

  it("program: a second team starts from the first; one kid, ticked onto both, one link, one account", async () => {
    const { createTeam, addTeamToProgram } = await import("@/server/teams");
    const r = await import("@/shared/roster/server");
    const prog = await import("@/shared/roster/program");
    const inv = await import("@/shared/roster/invites");
    const { claimSpot, unlinkSpot } = await import("@/shared/accounts/server");
    const { teamProducts } = await import("@/shared/db/access-schema");
    const { teamCoaches } = await import("@/db/schema");

    const varsity = await createTeam(db, ownerId, "Varsity", "high_school");
    expect((await prog.programOf(varsity.id, db))!.teams.map((t) => t.name)).toEqual(["Varsity"]);
    await db.update(teams).set({ formations: [{ id: "f1", name: "TRIPS RIGHT", players: [], updatedAt: "2026-12-01" }] }).where(eq(teams.id, varsity.id));
    await db.insert(teamProducts).values({ teamId: varsity.id, product: "breakdown", status: "active" });
    const jv = await addTeamToProgram(varsity.id, ownerId, "  JV   Blue ", db);
    expect(jv.name).toBe("JV Blue");
    expect(jv.programId).toBe(varsity.programId);
    expect(jv.formations.map((f) => f.name)).toEqual(["TRIPS RIGHT"]);
    expect((await db.select().from(teamProducts).where(eq(teamProducts.teamId, jv.id))).map((p) => p.product)).toEqual(["breakdown"]);
    expect((await db.select().from(teamCoaches).where(eq(teamCoaches.teamId, jv.id)))[0]).toMatchObject({ userId: ownerId, role: "owner" });
    expect((await prog.programOf(jv.id, db))!.teams.map((t) => t.name)).toEqual(["Varsity", "JV Blue"]);
    const elsewhere = await createTeam(db, ownerId, "Other school", "high_school");

    const [sam] = await db.insert(players).values({ teamId: varsity.id, name: "Sam K", jersey: "12", positions: ["Z"], classYear: 2028 }).returning();
    expect(await prog.setOnTeam(elsewhere.id, sam!.personId, true, db)).toBe(false); // another school's team: no
    expect(await prog.setOnTeam(jv.id, sam!.personId, true, db)).toBe(true);
    const onJv = (await r.listRoster(jv.id, {}, db))[0]!;
    expect(onJv).toMatchObject({ name: "Sam K", jersey: "12", positions: ["Z"], classYear: 2028, personId: sam!.personId });
    expect(await r.listRoster(elsewhere.id, {}, db)).toEqual([]);

    // name and class year are the kid's; number and positions are each team's
    await r.updatePlayer(varsity.id, sam!.id, { name: "Samuel K", jersey: "12", positions: "Z", grade: "2029" }, new Date("2026-10-15T12:00:00Z"), db);
    await r.updatePlayer(jv.id, onJv.id, { name: "Samuel K", jersey: "5", positions: "QB", grade: "2029" }, new Date("2026-10-15T12:00:00Z"), db);
    expect(await r.rosterPlayer(varsity.id, sam!.id, {}, db)).toMatchObject({ name: "Samuel K", jersey: "12", positions: ["Z"], classYear: 2029 });
    expect(await r.rosterPlayer(jv.id, onJv.id, {}, db)).toMatchObject({ name: "Samuel K", jersey: "5", positions: ["QB"], classYear: 2029 });

    // one live link per kid across the program
    const now = new Date("2026-12-02T12:00:00Z");
    const a = (await inv.createInvite(varsity.id, sam!.id, ownerId, now, db))!;
    expect((await inv.liveInvites(jv.id, now, db)).get(onJv.id)?.code).toBe(a.code);
    expect(await inv.inviteEveryone(jv.id, ownerId, now, db)).toBe(0); // he has one already
    const b = (await inv.createInvite(jv.id, onJv.id, ownerId, now, db))!;
    expect(await inv.inviteByCode(a.code, now, db)).toEqual({ ok: false, reason: "cancelled" });
    expect((await inv.liveInvites(varsity.id, now, db)).get(sam!.id)?.code).toBe(b.code);

    // claiming one spot claims both; "not their account" takes both back
    const [kid] = await db.insert(users).values({ name: "Samuel K", email: `prog${Date.now()}@x.test`, kind: "player" }).returning();
    expect(await claimSpot(jv.id, onJv.id, kid!.id, db)).toBe(true);
    expect((await r.rosterPlayer(varsity.id, sam!.id, {}, db))!.userId).toBe(kid!.id);
    await unlinkSpot(varsity.id, sam!.id, db);
    expect((await r.rosterPlayer(jv.id, onJv.id, {}, db))!.userId).toBeNull();
    expect(await db.select().from(users).where(eq(users.id, kid!.id))).toEqual([]); // an account with no spot left is gone

    // untick keeps history, tick again brings the same spot back; a team ticked later gets the account
    const [kid2] = await db.insert(users).values({ name: "Samuel K", email: `prog2${Date.now()}@x.test`, kind: "player" }).returning();
    expect(await claimSpot(varsity.id, sam!.id, kid2!.id, db)).toBe(true);
    await prog.setOnTeam(jv.id, sam!.personId, false, db);
    expect(await r.rosterPlayer(jv.id, onJv.id, { activeOnly: true }, db)).toBeNull();
    await prog.setOnTeam(jv.id, sam!.personId, true, db);
    expect(await r.rosterPlayer(jv.id, onJv.id, { activeOnly: true }, db)).toMatchObject({ jersey: "5", userId: kid2!.id });
    const fresh = await addTeamToProgram(varsity.id, ownerId, "Freshman", db);
    await prog.setOnTeam(fresh.id, sam!.personId, true, db);
    expect((await r.listRoster(fresh.id, {}, db))[0]).toMatchObject({ name: "Samuel K", userId: kid2!.id });
  });

  it("counts AI spending per team and warns near the budget", async () => {
    const { createTeam } = await import("@/server/teams");
    const usage = await import("@/teach/usage");
    const t = await createTeam(db, ownerId, "Spend", "youth");
    // 1M input ($4) + 100k output ($2) on Opus 5.5 = $6
    await usage.withAi(t.id, "write_topic", () => usage.recordUsage("claude-opus-5-5", { input_tokens: 1_000_000, output_tokens: 100_000 }, "write"));
    let s = await usage.monthSpend(t.id, db);
    expect(s.total).toBeCloseTo(6);
    expect(s.steps).toEqual([{ step: "write", calls: 1, cost: 6 }]);
    expect(s.level).toBe("ok");
    await db.update(teams).set({ aiBudgetUsd: 7 }).where(eq(teams.id, t.id));
    expect((await usage.monthSpend(t.id, db)).level).toBe("near");
    await db.update(teams).set({ aiBudgetUsd: 5 }).where(eq(teams.id, t.id));
    s = await usage.monthSpend(t.id, db);
    expect(s.level).toBe("over");
    expect((await usage.monthSpendByTeam([t.id], db)).get(t.id)).toBeCloseTo(6);
  });

  it("focuses Teach on the install, and tracks game-ready and study set progress", async () => {
    const { createTeam } = await import("@/server/teams");
    const svc = await import("@/teach/service");
    const progress = await import("@/teach/progress");
    const t = await createTeam(db, ownerId, "Ready", "youth");
    const [a, b] = await db
      .insert(topics)
      .values([
        { teamId: t.id, name: "Veer", nameKey: "VEER", inInstall: true, sort: 0 },
        { teamId: t.id, name: "Smash", nameKey: "SMASH", sort: 1 },
      ])
      .returning();
    expect(await svc.focusTopicIds(t.id, db)).toBeNull(); // off
    await svc.setInstallOnly(t.id, true, db);
    expect([...((await svc.focusTopicIds(t.id, db)) ?? [])]).toEqual([a!.id]);

    const qs = await db.insert(questions).values([0, 1, 2].map((i) => choice(t.id, a!.id, i))).returning();
    await db.insert(questions).values(choice(t.id, b!.id, 9));
    const [p1, p2] = await db
      .insert(players)
      .values([
        { teamId: t.id, name: "Ready Kid", positions: ["QB"] },
        { teamId: t.id, name: "New Kid", positions: ["X"] },
      ])
      .returning();
    for (const q of qs) await svc.gradeAttempt({ teamId: t.id, playerId: p1!.id, questionId: q.id, given: "a", responseMs: 1, mode: "practice" }, db);
    await svc.gradeAttempt({ teamId: t.id, playerId: p2!.id, questionId: qs[0]!.id, given: "a", responseMs: 1, mode: "practice" }, db); // one answer isn't enough

    const ready = (await progress.gameReady(t.id, db))!;
    expect(ready.ready).toBe(1);
    expect(ready.rows.map((r) => [r.name, r.ready])).toEqual([
      ["Ready Kid", true],
      ["New Kid", false],
    ]);

    await db.insert(studySets).values({ teamId: t.id, name: "Week 1", topicIds: [a!.id, b!.id], positions: ["QB"] });
    const [set] = await progress.setProgress(t.id, db);
    expect(set!.rows.map((r) => [r.name, r.known])).toEqual([["Ready Kid", 1]]); // only QBs; Veer known, Smash not yet
    expect(set!.done).toBe(0);
  });

  it("brings a coach's work over from another of their teams, as drafts to approve", async () => {
    const { createTeam } = await import("@/server/teams");
    const { copyFromTeam } = await import("@/teach/reuse");
    const last = await createTeam(db, ownerId, "Last season", "youth");
    const next = await createTeam(db, ownerId, "This season", "youth");
    await db.update(teams).set({ naming: { positions: [], direction: { words: [], rule: "R" }, call_order: [], formations: [], formation_tags: [], backfields: [], motions: [], plays: [], other: [], fronts: [], coverages: [], stunts: [], blitzes: [] } }).where(eq(teams.id, last.id));
    const [lt] = await db.insert(topics).values({ teamId: last.id, name: "Veer", nameKey: "VEER" }).returning();
    const [nt] = await db.insert(topics).values({ teamId: next.id, name: "Veer", nameKey: "VEER" }).returning();
    await db.insert(gaps).values([
      { teamId: last.id, topicId: lt!.id, question: "Who is the pitch key?", status: "answered", answer: "The OLB." },
      { teamId: last.id, topicId: lt!.id, question: "How deep is F?", status: "approved", answer: "5 yards." },
    ]);
    await db.insert(gaps).values({ teamId: next.id, topicId: nt!.id, question: "Who is the pitch key?", status: "open" });
    await db.insert(lessons).values({ teamId: last.id, topicId: lt!.id, audience: "ALL", title: "Veer", body: "b", status: "approved", sourcePages: [52] });
    await db.insert(questions).values([
      choice(last.id, lt!.id, 0),
      choice(last.id, lt!.id, 1, { format: "tap", data: { kind: "tap", pageNo: 1, target: { x: 0, y: 0, w: 1, h: 1, label: "F" } } as never }),
    ]);
    const [own] = await db.insert(questions).values(choice(next.id, nt!.id, 5, { status: "draft", tier: "core" })).returning();

    const r = await copyFromTeam(last.id, next.id, ownerId, db);
    expect(r).toEqual({ naming: 1, topics: 1, answers: 2, lessons: 1, questions: 1 }); // the tap question stays behind
    const g = await db.select().from(gaps).where(eq(gaps.topicId, nt!.id));
    expect(g.map((x) => [x.question, x.status, x.answer]).sort()).toEqual([
      ["How deep is F?", "answered", "5 yards."],
      ["Who is the pitch key?", "answered", "The OLB."],
    ]);
    const ls = await db.select().from(lessons).where(eq(lessons.topicId, nt!.id));
    expect(ls.map((l) => [l.status, l.sourcePages])).toEqual([["draft", []]]);
    const qs = await db.select().from(questions).where(eq(questions.topicId, nt!.id));
    expect(qs.find((q) => q.id === own!.id)?.tier).toBe("reserve"); // its own draft steps aside
    expect(qs.filter((q) => q.id !== own!.id).map((q) => [q.status, q.tier])).toEqual([["draft", "core"]]);
    expect((await db.select().from(teams).where(eq(teams.id, next.id)))[0]!.naming).not.toBeNull();
  });

  it("saves a play drawn in the builder; it's approved without the old read checklist and quizzed", async () => {
    const { createTeam } = await import("@/server/teams");
    const plays = await import("@/server/plays");
    const { quizPlays } = await import("@/server/quiz");
    const { emptyPlay } = await import("@/domain/play");
    const t = await createTeam(db, ownerId, "Builder", "youth");
    const p = (id: string, x: number, y: number, extra = {}) => ({ id, position: id, x, y, on_ball: y === 0, side: x < 0 ? "left" : "right", split: null, assignment_type: "unknown", route: null, block: null, path: null, notes: null, ...extra });
    const data = {
      ...emptyPlay("SPREAD RIGHT, SMASH"),
      play_type: "pass",
      players: [p("C", 0, 0), p("QB", 0, -5), p("Z", 14, 0, { assignment_type: "route", route: { name: "hitch", depth_yards: "unknown", break_direction: "unknown", notes: null, path: null } })],
    };
    const id = await plays.createBuiltPlay(t.id, data, db);
    const row = (await plays.getPlay(t.id, id, db))!;
    expect(plays.isConverted(row) && plays.isBuilt(row)).toBe(true);
    await plays.approvePlay(t.id, id, ownerId, "youth", db);
    expect((await quizPlays(t.id, undefined, db)).map((q) => q.data.name)).toEqual(["SPREAD RIGHT, SMASH"]);
  });

  it("shares approved answers by concept with other coaches, only from teams that share", async () => {
    const { createTeam } = await import("@/server/teams");
    const { sharedAnswers } = await import("@/teach/shared");
    const s = await createTeam(db, ownerId, "Sharer", "youth");
    const t = await createTeam(db, otherId, "Learner", "youth");
    const [st] = await db.insert(topics).values({ teamId: s.id, name: "Zarkmills", nameKey: "ZARKMILLS" }).returning();
    await db.insert(gaps).values({ teamId: s.id, topicId: st!.id, question: "QB read on Zarkmills?", status: "approved", answer: "Read the safety: post or dig." });
    expect(await sharedAnswers(t.id, "Zarkmills concept", 20, db)).toContain("Read the safety: post or dig.");
    expect(await sharedAnswers(s.id, "Zarkmills", 20, db)).toBe(""); // never your own team
    expect(await sharedAnswers(t.id, "Quokkaflood", 20, db)).toBe(""); // a different concept
    await db.update(teams).set({ shareAnswers: false }).where(eq(teams.id, s.id));
    expect(await sharedAnswers(t.id, "Zarkmills concept", 20, db)).toBe("");
  });

  it("keeps a new team's AI off until the admin turns it on, and stops it at the monthly cap", async () => {
    const { createTeam } = await import("@/server/teams");
    const usage = await import("@/teach/usage");
    const admin = await import("@/server/admin");
    const stamp = Date.now();
    const [newbie] = await db.insert(users).values({ name: "New", email: `new${stamp}@x.test` }).returning();
    const t = await createTeam(db, newbie!.id, "Gate", "youth");
    expect(t.aiAccess).toBe("pending");
    expect(await usage.aiBlockedReason(t.id, db)).toBe(usage.AI_NOT_ON);
    await expect(usage.withAi(t.id, "x", () => usage.checkAi(db))).rejects.toBeInstanceOf(usage.AiBlocked);

    await admin.setAiAccess(t.id, "on", db);
    expect(await usage.aiBlockedReason(t.id, db)).toBeNull();
    await usage.withAi(t.id, "x", () => usage.checkAi(db)); // no throw
    // the coach is vetted now: their next team starts with AI on
    expect((await createTeam(db, newbie!.id, "Gate 2", "youth")).aiAccess).toBe("on");

    // $6 spent against a $5 cap: blocked; raise the cap and it runs again
    await usage.withAi(t.id, "write_topic", () => usage.recordUsage("claude-opus-5-5", { input_tokens: 1_000_000, output_tokens: 100_000 }, "write"));
    await admin.setAiCap(t.id, 5, db);
    expect(await usage.aiBlockedReason(t.id, db)).toBe(usage.AI_LIMIT);
    await admin.setAiCap(t.id, 50, db);
    expect(await usage.aiBlockedReason(t.id, db)).toBeNull();
    await admin.setAiAccess(t.id, "off", db);
    expect(await usage.aiBlockedReason(t.id, db)).toBe(usage.AI_OFF);

    // the admin list shows the team, its owner and its spend
    const row = (await admin.adminTeams(db)).find((x) => x.id === t.id)!;
    expect(row.ownerEmail).toBe(`new${stamp}@x.test`);
    expect(row.spend).toBeCloseTo(6);
    expect(row.cap).toBe(50);
    expect(row.access).toBe("off");
    expect(await admin.isAdmin(newbie!.id, db)).toBe(false);
  });

  it("grades own-words answers with a word check while AI is off; players still get an answer to questions", async () => {
    const { createTeam } = await import("@/server/teams");
    const svc = await import("@/teach/service");
    const [u] = await db.insert(users).values({ name: "Off", email: `off${Date.now()}@x.test` }).returning();
    const t = await createTeam(db, u!.id, "AI off", "youth");
    const [p] = await db.insert(players).values({ teamId: t.id, name: "Kid" }).returning();
    const [tp] = await db.insert(topics).values({ teamId: t.id, name: "Smash", nameKey: "SMASH" }).returning();
    const [q] = await db
      .insert(questions)
      .values({ teamId: t.id, topicId: tp!.id, format: "open", prompt: "What is Smash?", data: { kind: "open", modelAnswer: "Hitch and corner", keyPoints: ["outside hitch", "slot corner route"] }, explanation: "x", status: "approved", sort: 0 })
      .returning();
    const r = await svc.gradeAttempt({ teamId: t.id, playerId: p!.id, questionId: q!.id, given: "The slot runs a corner route, outside guy a hitch", responseMs: 1, mode: "practice" }, db);
    expect(r.correct).toBe(true);
    expect(r.feedback).toMatch(/coach's answer/);
    expect(svc.keyPointScore("corner", ["outside hitch", "slot corner route"])).toBe(0);
    await db.insert(lessons).values({ teamId: t.id, topicId: tp!.id, audience: "ALL", title: "Smash", body: "Hitch and corner.", status: "approved", sort: 0 });
    const out = await svc.ask(t.id, p!.id, "ALL", "QB", "What is Smash?", db);
    expect(out.answer).toMatch(/Ask your coach/);
  });

  it("the database itself refuses to link one team's rows to another team's", async () => {
    const { createTeam } = await import("@/server/teams");
    const a = await createTeam(db, ownerId, "Guard A", "youth");
    const b = await createTeam(db, ownerId, "Guard B", "youth");
    const [ta] = await db.insert(topics).values({ teamId: a.id, name: "Guarded", nameKey: "GUARDED" }).returning();
    const [pb] = await db.insert(players).values({ teamId: b.id, name: "Kid" }).returning();
    // a gap on team B under team A's topic
    await expect(db.insert(gaps).values({ teamId: b.id, topicId: ta!.id, question: "?" })).rejects.toThrow();
    // team A's question flagged by team B's player
    const [qa] = await db.insert(questions).values(choice(a.id, ta!.id, 0)).returning();
    const { questionFlags } = await import("@/db/teach-schema");
    await expect(db.insert(questionFlags).values({ teamId: a.id, questionId: qa!.id, playerId: pb!.id, note: "x" })).rejects.toThrow();
    // moving a row to another team without its parent is refused too
    const [ga] = await db.insert(gaps).values({ teamId: a.id, topicId: ta!.id, question: "?" }).returning();
    await expect(db.update(gaps).set({ teamId: b.id }).where(eq(gaps.id, ga!.id))).rejects.toThrow();
  });

  it("finds the same concept across teams through Postgres' concept words", async () => {
    const { conceptWords } = await import("@/teach/shared");
    const [r] = await db.insert(topics).values({ teamId: (await (await import("@/server/teams")).createTeam(db, ownerId, "Words", "youth")).id, name: "Mills / Memphis vs 4-3 (Right)", nameKey: "MILLSMEMPHIS" }).returning();
    expect([...r!.conceptWords!].sort()).toEqual([...new Set(conceptWords("Mills / Memphis vs 4-3 (Right)"))].sort());
  });
});
