/**
 * "Describe how you call it": the model's draft is cleaned against the
 * team's playbook, shown on the team's plays, and saved only when the coach
 * says so. The model here is canned: it returns some settings that are real
 * and some that name things the playbook doesn't have.
 */
import { eq } from "drizzle-orm";
import type { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { createDb, type Db } from "@/db";
import { plays, teams, users } from "@/db/schema";
import type { SystemDraft } from "@/domain/call-system";
import { emptyPlay } from "@/domain/play";
import { SMASH } from "../fixtures/sample-plays";
import { planSheet, sheetFromTemplate, sheetOrder } from "@/domain/play-sheet";

let db: Db;
let pool: Pool;
let ownerId: string;

beforeAll(async () => {
  process.env.DATABASE_URL = inject("dbUrl");
  ({ db, pool } = createDb(inject("dbUrl")));
  const [u] = await db.insert(users).values({ name: "HC", email: `cs${Date.now()}@x.test` }).returning();
  ownerId = u!.id;
});
afterAll(async () => {
  await pool?.end();
});

const draft: SystemDraft = {
  summary: "Formation, then the play's number from the band.",
  parts: ["formation", "play", "play"],
  formation: "code",
  play: "number",
  numbers_by: "concept",
  numbering: "order",
  style: "list",
  grid_rows: [],
  code_words: [
    { formation: "trips right", words: ["texas", "Tulsa"] },
    { formation: "WISHBONE", words: ["x"] },
  ],
  dummy_words: ["bingo", "Bingo", "omaha"],
  dummies: 7,
  live_words: [],
  dead_words: [],
  signals: [
    { kind: "digit", of: "3", signal: "tap the hat" },
    { kind: "digit", of: "33", signal: "no such digit" },
    { kind: "formation", of: "WISHBONE", signal: "not ours" },
  ],
  drawings: false,
  color_by: "type",
  sections: [
    { name: "Passes", rules: [{ tag: "type", values: ["Pass"] }] },
    { name: "Red zone", rules: [] },
    { name: "Wishbone stuff", rules: [{ tag: "formation", values: ["WISHBONE"] }] },
    { name: "passes", rules: [] },
  ],
  cannot: ["The number's digits can't mean the back and the hole."],
};

describe("describe how you call it", () => {
  it("sets up only what the playbook has, shows it on the team's plays, and saves on the coach's say", { timeout: 60_000 }, async () => {
    const { createTeam } = await import("@/server/teams");
    const team = await createTeam(db, ownerId, "Callers", "youth");
    const other = await createTeam(db, ownerId, "Not them", "youth");
    const play = (name: string, type: "pass" | "run") => ({
      teamId: team.id,
      name,
      data: { ...emptyPlay(name), play_type: type, players: SMASH.players },
      side: "offense" as const,
      playType: type,
      status: "approved" as const,
      extraction: "done" as const,
    });
    const [smash, mesh, zone] = await db
      .insert(plays)
      .values([play("TRIPS RIGHT, SMASH", "pass"), play("ACE, MESH", "pass"), play("ACE, ZONE", "run")])
      .returning();

    const cs = await import("@/server/call-system");
    const seen: string[] = [];
    const model: import("@/server/call-system").SystemModel = async (text, ctx) => {
      seen.push(text);
      // the model is told what the playbook has, and nothing about anyone else's
      expect(ctx.formations.sort()).toEqual(["ACE", "TRIPS RIGHT"]);
      expect(ctx.values.type.map((v) => v.label)).toContain("Pass");
      return draft;
    };
    await expect(cs.proposeSystem(team.id, "too short", null, model, db)).rejects.toThrow();
    await expect(cs.proposeSystem(other.id, "Formation by code word then the number from the band.", null, model, db)).rejects.toThrow(/Add plays/);
    expect(seen).toEqual([]);

    const p = await cs.proposeSystem(team.id, "Formation by code word then the number from the band.", null, model, db);
    // cleaned: each part once, only our formations, capped counts, real digits only
    expect(p.setup.calling.recipe).toEqual([]);
    expect(p.setup.calling.formation).toBe("code");
    expect(p.setup.calling.codeWords).toEqual({ "TRIPS RIGHT": ["TEXAS", "TULSA"] });
    expect(p.setup.calling.dummyWords).toEqual(["BINGO", "OMAHA"]);
    expect(p.setup.calling.dummies).toBe(3);
    expect(p.setup.calling.signals).toEqual({ "d:3": "tap the hat" });
    expect(p.setup.team.numbersBy).toBe("concept");
    // the sheet: a rule on a value the playbook has is kept; one on a value it doesn't have is said, not faked
    expect(p.setup.sheet.map((s) => [s.name, s.rule ?? null])).toEqual([
      ["Passes", { type: ["pass"] }],
      ["Red zone", null],
      ["Wishbone stuff", null],
    ]);
    expect(p.setup.cannot).toHaveLength(2);
    expect(p.setup.cannot[1]).toMatch(/Wishbone stuff/);
    expect(p.sections[0]!.rule).toBe("Play type: Pass");
    expect(p.sections.map((s) => [s.name, s.fills, s.n])).toEqual([
      ["Passes", true, 2],
      ["Red zone", false, 0],
      ["Wishbone stuff", false, 0],
    ]);
    // shown on the team's own plays; nothing saved yet
    expect(p.examples.map((e) => e.name).sort()).toEqual(["ACE, MESH", "ACE, ZONE", "TRIPS RIGHT, SMASH"]);
    const said = p.examples.find((e) => e.name === "TRIPS RIGHT, SMASH")!.said!;
    expect(said).toMatch(/^(TEXAS|TULSA) \d+ /);
    expect(p.examples.find((e) => e.name === "ACE, ZONE")!.said).toMatch(/^ACE \d+ /);
    expect(await cs.getCallSystem(team.id, db)).toBeNull();
    const w = await import("@/server/wristband");
    const before = await w.getWristband(team.id, db);
    expect(before.numbersBy).toBe("play");

    // saving: another team's band can't be written, and a bent setup is refused
    await expect(cs.applySystem(other.id, "nope", p.setup, "Formation by code word then the number.", db)).rejects.toThrow();
    await expect(cs.applySystem(team.id, before.bands[0]!.id, { ...p.setup, calling: { ...p.setup.calling, dummies: 9 } }, "Formation by code word then the number.", db)).rejects.toThrow();
    const saved = await cs.applySystem(team.id, before.bands[0]!.id, p.setup, "Formation by code word then the number.", db);
    expect(saved.sheet).toHaveLength(3);
    const after = await w.getWristband(team.id, db);
    expect(after.numbersBy).toBe("concept");
    expect(after.bands[0]!.calling.formation).toBe("code");
    expect(after.bands[0]!.calling.codeWords).toEqual({ "TRIPS RIGHT": ["TEXAS", "TULSA"] });
    expect((await cs.getCallSystem(team.id, db))!.description).toMatch(/code word/);
    expect(await cs.getCallSystem(other.id, db)).toBeNull();
    const [untouched] = await db.select({ w: teams.wristband }).from(teams).where(eq(teams.id, other.id));
    expect(untouched!.w).toEqual({});
    // no play was written to
    const rows = await db.select({ name: plays.name, updatedAt: plays.updatedAt, createdAt: plays.createdAt }).from(plays).where(eq(plays.teamId, team.id));
    expect(rows.map((r) => r.name).sort()).toEqual(["ACE, MESH", "ACE, ZONE", "TRIPS RIGHT, SMASH"]);

    // a game plan's sheet from the layout: "Passes" fills itself, and a pass added to the plan later lands in it
    const { playbookPlays } = await import("@/server/playbook");
    const g = await import("@/server/game-plans");
    const plan = await g.createPlan(team.id, "Eagles", null, db);
    let gp = await g.updatePlan(team.id, plan.id, { playIds: [zone!.id, smash!.id], sheet: sheetFromTemplate(saved.sheet) }, db);
    let book = await playbookPlays(team.id, db);
    expect(planSheet(gp.sheet, gp.playIds, book).sections.map((s) => s.playIds)).toEqual([[smash!.id], [], []]);
    gp = await g.updatePlan(team.id, plan.id, { playIds: [zone!.id, smash!.id, mesh!.id] }, db);
    book = await playbookPlays(team.id, db);
    const sheet = planSheet(gp.sheet, gp.playIds, book);
    expect(sheet.sections[0]!.playIds).toEqual([smash!.id, mesh!.id]);
    expect(sheetOrder(sheet)).toEqual([smash!.id, mesh!.id]);
  });
});
