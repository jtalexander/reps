/**
 * Saved formations: save once, every play starts from it, and moving a player
 * in the formation moves him in the plays drawn from it. Plus the Playbook's
 * tags and saved views.
 */
import { eq } from "drizzle-orm";
import type { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { createDb, type Db } from "@/db";
import { plays, users } from "@/db/schema";
import { emptyPlay, type PlayData, type Player } from "@/domain/play";

let db: Db;
let pool: Pool;
let ownerId: string;

beforeAll(async () => {
  process.env.DATABASE_URL = inject("dbUrl");
  ({ db, pool } = createDb(inject("dbUrl")));
  const [u] = await db.insert(users).values({ name: "OC", email: `oc${Date.now()}@x.test` }).returning();
  ownerId = u!.id;
});
afterAll(async () => {
  await pool?.end();
});

const p = (id: string, x: number, y: number, more: Partial<Player> = {}): Player => ({ id, position: id, x, y, on_ball: Math.abs(y) < 0.8, side: x < -1 ? "left" : x > 1 ? "right" : "middle", split: null, assignment_type: "unknown", route: null, block: null, path: null, notes: null, ...more });
const OL = [p("LT", -2.6, 0), p("LG", -1.3, 0), p("C", 0, 0), p("RG", 1.3, 0), p("RT", 2.6, 0)];
const trips = [...OL, p("X", -14, 0), p("H", 6, -1), p("Y", 9, -1), p("Z", 14, 0), p("QB", 0, -5), p("RB", -1.5, -5)];

describe("formations and the playbook", () => {
  it("saves a formation, lines plays up from it, and moves plays drawn from it", { timeout: 60_000 }, async () => {
    const { createTeam } = await import("@/server/teams");
    const team = await createTeam(db, ownerId, "Formations", "youth");
    const f = await import("@/server/formations");
    const { formation } = await f.saveFormation(team.id, { name: "Trips right", players: trips.map((x) => ({ ...x, assignment_type: "route" as const, route: { name: "go", depth_yards: "unknown" as const, break_direction: "unknown" as const, notes: null, path: null } })) }, {}, db);
    expect(formation.name).toBe("TRIPS RIGHT");
    expect(formation.players.every((x) => x.route === null && x.assignment_type === "unknown")).toBe(true); // a formation has no jobs
    await expect(f.saveFormation(team.id, { name: "TRIPS  RIGHT", players: trips }, {}, db)).rejects.toThrow(/already have/);

    // the builder's Formation pick lines up from the saved formation (left is the mirror)
    const { lineupFor } = await import("@/teach/lineup");
    const lu = await lineupFor(team.id, { formation: "TRIPS", dir: "LEFT", tag: "" }, null, db);
    expect(lu).toMatchObject({ kind: "lineup", from: "your TRIPS RIGHT formation", mirrored: true });

    // two plays drawn from it, one from something else
    const smash: PlayData = { ...emptyPlay("TRIPS RIGHT, SMASH"), play_type: "pass", formation: { ...emptyPlay().formation, name: "Trips Right" }, players: trips.map((x) => (x.id === "H" ? { ...x, assignment_type: "route" as const, route: { name: "corner", depth_yards: 10, break_direction: "out" as const, notes: null, path: null } } : x)) };
    const [a] = await db.insert(plays).values({ teamId: team.id, name: smash.name, data: smash, playType: "pass", status: "approved", extraction: "done" }).returning();
    const other: PlayData = { ...smash, name: "DOUBLES RIGHT, SMASH", formation: { ...smash.formation, name: "DOUBLES RIGHT" } };
    const [b] = await db.insert(plays).values({ teamId: team.id, name: other.name, data: other, playType: "pass", status: "approved", extraction: "done" }).returning();
    expect((await f.formationUse(team.id, db))["TRIPS RIGHT"]).toBe(1);

    // the coach tightens the H in the formation, and moves the plays drawn from it too
    const moved = trips.map((x) => (x.id === "H" ? { ...x, x: 5.5 } : x));
    const r = await f.saveFormation(team.id, { id: formation.id, name: "TRIPS RIGHT", players: moved }, { movePlays: true }, db);
    expect(r.moved).toBe(1);
    const [a2] = await db.select().from(plays).where(eq(plays.id, a!.id));
    const h = a2!.data!.players.find((x) => x.id === "H")!;
    expect(h.x).toBe(5.5);
    expect(h.route?.name).toBe("corner"); // his job stays
    const [b2] = await db.select().from(plays).where(eq(plays.id, b!.id));
    expect(b2!.data!.players.find((x) => x.id === "H")!.x).toBe(6); // a play from another formation doesn't move

    // a formation drawing in a playbook is a formation, not a play: it waits on the Formations page
    const proData = { ...emptyPlay("PRO RIGHT"), players: [...OL, p("Y", 4, 0), p("X", -14, 0), p("Z", 12, -1), p("QB", 0, -1), p("F", 0, -4), p("RB", 0, -6.5)] };
    const [pro] = await db.insert(plays).values({ teamId: team.id, name: "PRO RIGHT (21 personnel)", data: proData, playType: "unknown", kind: "formation", status: "draft", extraction: "done" }).returning();
    const fromBook = await f.playbookFormations(team.id, db);
    expect(fromBook.map((x) => x.name)).toEqual(["PRO RIGHT"]);
    const pbf = await import("@/server/playbook");
    const { listPlays, createBuiltPlay, savePlayData } = await import("@/server/plays");
    expect((await pbf.playbookPlays(team.id, db)).some((x) => x.name.startsWith("PRO RIGHT"))).toBe(false);
    expect((await listPlays(team.id, db)).some((x) => x.id === pro!.id)).toBe(false);
    expect((await f.formationUse(team.id, db))["PRO RIGHT"]).toBeUndefined(); // a formation drawing isn't a play drawn from itself

    // drawn in the builder with no jobs and no play type: a formation too; with a job, a play
    const drawnId = await createBuiltPlay(team.id, { ...proData, name: "ACE" }, db);
    const [drawn] = await db.select().from(plays).where(eq(plays.id, drawnId));
    expect(drawn!.kind).toBe("formation");
    const withJob = { ...proData, name: "ACE DIVE", players: proData.players.map((x) => (x.id === "F" ? { ...x, assignment_type: "carry" as const, path: [[0, 0], [0, 4]] as [number, number][] } : x)) };
    expect((await db.select().from(plays).where(eq(plays.id, await createBuiltPlay(team.id, withJob, db))))[0]!.kind).toBe("play");
    // giving the formation drawing a job makes it a play
    expect((await savePlayData(team.id, drawnId, { ...withJob, name: "ACE" }, { level: "youth", database: db })).kind).toBe("play");

    // the coach can overrule Reps either way, only inside his own team
    const other2 = await createTeam(db, ownerId, "Other", "youth");
    await expect(f.setPlayKind(other2.id, pro!.id, "play", db)).rejects.toThrow(/wasn't found/);
    await f.setPlayKind(team.id, pro!.id, "play", db);
    expect(await f.playbookFormations(team.id, db)).toEqual([]);
    await f.setPlayKind(team.id, a!.id, "formation", db);
    expect((await pbf.playbookPlays(team.id, db)).some((x) => x.id === a!.id)).toBe(false);
    await f.setPlayKind(team.id, a!.id, "play", db);

    // the migration that sorts plays already read agrees with the rule (run here, then undone)
    const { readFileSync } = await import("node:fs");
    const { sql } = await import("drizzle-orm");
    const backfill = readFileSync("drizzle/0038_play_kind.sql", "utf8").split("--> statement-breakpoint")[1]!;
    const stray = proData.players.map((x) => (x.id === "X" ? { ...x, path: [[0, 0], [0, 3]] as [number, number][] } : x));
    const old = (name: string, more: Partial<typeof plays.$inferInsert>) => ({ teamId: team.id, name, data: { ...proData, name }, playType: "unknown", status: "draft" as const, extraction: "done" as const, ...more });
    await db
      .transaction(async (tx) => {
        const made = await tx
          .insert(plays)
          .values([
            old("OLD LINEUP", {}),
            old("OLD WITH A JOB", { data: { ...proData, name: "OLD WITH A JOB", players: stray } }),
            old("OLD READER SAID FORMATION", { data: { ...proData, name: "OLD READER SAID FORMATION", players: stray }, aiRaw: { drawingKey: "9.1", drawing: { kind: "formation" } } }),
            old("OLD TYPED", { data: { ...proData, name: "OLD TYPED", play_type: "run" }, playType: "run" }),
            old("OLD DEFENSE", { data: { ...proData, name: "OLD DEFENSE", side: "defense" }, side: "defense" }),
            old("OLD UNREAD", { data: null }),
          ])
          .returning({ id: plays.id, name: plays.name });
        await tx.execute(sql.raw(backfill));
        const after = await tx.select({ name: plays.name, kind: plays.kind }).from(plays).where(eq(plays.teamId, team.id));
        const kindOf = (n: string) => after.find((x) => x.name === n)!.kind;
        expect(made).toHaveLength(6);
        expect(kindOf("OLD LINEUP")).toBe("formation");
        expect(kindOf("OLD WITH A JOB")).toBe("play");
        expect(kindOf("OLD READER SAID FORMATION")).toBe("formation");
        expect(kindOf("OLD TYPED")).toBe("play");
        expect(kindOf("OLD DEFENSE")).toBe("play");
        expect(kindOf("OLD UNREAD")).toBe("play");
        expect(kindOf("TRIPS RIGHT, SMASH")).toBe("play");
        throw new Error("undo");
      })
      .catch((e: Error) => {
        if (e.message !== "undo") throw e;
      });

    // the Playbook finds plays by their tags, and saves views
    const pb = await import("@/server/playbook");
    const rows = await pb.playbookPlays(team.id, db);
    const smashRow = rows.find((x) => x.name === "TRIPS RIGHT, SMASH")!;
    expect(smashRow.facets.personnel?.[0]?.value).toBe("10");
    expect(smashRow.facets.direction?.[0]?.value).toBe("right");
    expect(rows.find((x) => x.name.startsWith("PRO RIGHT"))!.facets.personnel?.[0]?.value).toBe("21");
    // the coach's sorting tags: set on his own plays only, and they become filters and groups
    const { setCallTags } = await import("@/server/plays");
    expect(await setCallTags(other2.id, [a!.id], { yards: "shot" }, db)).toBe(0); // another team's play: nothing
    expect(await setCallTags(team.id, [a!.id, b!.id], { yards: "long", field: "boundary" }, db)).toBe(2);
    expect(await setCallTags(team.id, [a!.id], { field: null, dir: "middle" }, db)).toBe(1);
    const tagged = (await pb.playbookPlays(team.id, db)).find((x) => x.id === a!.id)!;
    expect(tagged.facets.yards).toEqual([{ value: "long", label: "8-15 yards" }]);
    expect(tagged.facets.field).toEqual([]);
    expect(tagged.facets.direction).toEqual([{ value: "middle", label: "Middle" }]); // the coach's word beats the name's "RIGHT"
    expect((await pb.playbookPlays(team.id, db)).find((x) => x.id === b!.id)!.facets.field?.[0]?.value).toBe("boundary");
    await setCallTags(team.id, [a!.id], { dir: null }, db);

    const views = await pb.saveView(team.id, "Trips passes", "formation=TRIPS&type=pass", db);
    expect(views.map((v) => v.name)).toEqual(["Trips passes"]);
    expect(await pb.saveView(team.id, "trips passes", "formation=TRIPS", db)).toHaveLength(1); // same name replaces
    await expect(pb.saveView(team.id, "Nothing", "", db)).rejects.toThrow();
    expect(await pb.deleteView(team.id, views[0]!.id, db)).toHaveLength(1);
  });
});
