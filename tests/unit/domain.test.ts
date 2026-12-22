import { describe, expect, it } from "vitest";
import { applyConcept, LIBRARY_BY_KEY, recognizeConcept, CONCEPT_LIBRARY } from "@/domain/concepts";
import { buildLook, defenderForKey } from "@/domain/defense";
import { patchCallTags } from "@/domain/call-tags";
import { groupPlays, type PlayFacets } from "@/domain/facets";
import { formationNameFrom, isFormationDrawing } from "@/domain/formations";
import { emptyPlay, flipPlay, PlayDataSchema, UNKNOWN, type PlayData, type Player } from "@/domain/play";
import { readiness } from "@/domain/readiness";
import { normalizeRouteName, routePath } from "@/domain/routes";
import { candidates, isCorrect, questionsFor, typesForPositions, type QuizContext, type QuizPlay } from "@/domain/quiz";
import { buildQuiz, nextState } from "@/domain/srs";
import { EMPTY_TERMS } from "@/domain/terms";
import { toPlayData, type Extracted } from "@/domain/extraction";
import { addPlay, addSection, buildSheet, cleanSheet, dropRule, fitsRule, movePlay, moveSection, offSheet, removePlay, removeSection, renameSection, resolveSheet, ruleText, sheetFromTemplate, sheetOrder } from "@/domain/play-sheet";
import { JET, SMASH, ZONE, ZONE_READ, SAMPLE_PLAYS } from "../fixtures/sample-plays";

const ctx = (positions: string[], level: QuizContext["level"] = "middle_school"): QuizContext => ({ terms: EMPTY_TERMS, level, positions, allowFlip: false });
const asQuiz = (): QuizPlay[] => SAMPLE_PLAYS.map((d, i) => ({ id: `p${i}`, data: d, qbReady: readiness(d, "middle_school").qbReady }));

describe("routes", () => {
  it("normalizes common names", () => {
    expect(normalizeRouteName("Fly")).toBe("go");
    expect(normalizeRouteName("Quick Out")).toBe("quick_out");
    expect(normalizeRouteName("shallow")).toBe("drag");
  });
  it("draws outside breaks toward the receiver's sideline on both sides", () => {
    const r = { name: "out", depth_yards: 10, break_direction: "unknown" as const, notes: null, path: null };
    expect(routePath(r, { x: 15, side: "right" })!.at(-1)![0]).toBeGreaterThan(0);
    expect(routePath(r, { x: -15, side: "left" })!.at(-1)![0]).toBeLessThan(0);
  });
});

describe("concepts", () => {
  it("fills Smash reads by route and marks them suggested", () => {
    const raw = PlayDataSchema.parse({ ...SMASH, pass_details: null, suggested: [], from_concept: [] });
    const concept = recognizeConcept(raw, CONCEPT_LIBRARY)!;
    expect(concept.key).toBe("smash");
    const filled = applyConcept(raw, concept);
    expect(filled.pass_details!.progression.map((s) => s.player)).toEqual(["Y", "Z"]);
    expect(filled.pass_details!.vs_coverage.cover_3!.target).toBe("Z");
    expect(filled.suggested).toContain("pass_details.presnap_read");
  });
  it("never overwrites what the coach typed, except linked fields on refresh", () => {
    const typed = { ...SMASH, pass_details: { ...SMASH.pass_details!, presnap_read: "Coach's words" }, from_concept: SMASH.from_concept.filter((p) => p !== "pass_details.presnap_read") };
    const edited = { ...LIBRARY_BY_KEY.get("smash")!, presnap_read: "New team read" };
    expect(applyConcept(typed, edited, { refresh: true }).pass_details!.presnap_read).toBe("Coach's words");
    expect(applyConcept(SMASH, edited, { refresh: true }).pass_details!.presnap_read).toBe("New team read");
  });
});

describe("readiness (QB-ready gate)", () => {
  it("sample plays are complete at middle school", () => {
    for (const p of SAMPLE_PLAYS) expect(readiness(p, "middle_school").missing).toEqual([]);
  });
  it("a pass play without reads is not QB-ready", () => {
    const p = { ...SMASH, pass_details: { ...SMASH.pass_details!, presnap_read: UNKNOWN, progression: [] } };
    const r = readiness(p, "youth");
    expect(r.complete).toBe(false);
    expect(r.missing.map((m) => m.path)).toEqual(expect.arrayContaining(["pass_details.presnap_read", "pass_details.progression"]));
  });
  it("option plays need a read key and give/keep rules", () => {
    const p = { ...ZONE_READ, option_details: { ...ZONE_READ.option_details!, read_key: UNKNOWN } };
    expect(readiness(p, "youth").missing.map((m) => m.path)).toContain("option_details.read_key");
  });
  it("run plays need point of attack and ball carrier", () => {
    const p = { ...ZONE, run_details: { ...ZONE.run_details!, ball_carrier: UNKNOWN } };
    expect(readiness(p).missing.map((m) => m.path)).toContain("run_details.ball_carrier");
  });
  it("high school expects coverage answers", () => {
    const p = { ...SMASH, pass_details: { ...SMASH.pass_details!, vs_coverage: { cover_0: null, cover_1: null, cover_2: null, cover_3: null, cover_4: null } } };
    expect(readiness(p, "middle_school").complete).toBe(true);
    expect(readiness(p, "high_school").complete).toBe(false);
  });
});

describe("defense", () => {
  it("finds the zone-read key in every front", () => {
    for (const front of ["4-3", "4-2-5", "3-4", "5-3", "4-4"] as const) {
      expect(defenderForKey(buildLook(ZONE_READ, "cover_3", front), "backside_de")).toBeDefined();
    }
  });
  it("man coverage assigns every eligible receiver once", () => {
    const look = buildLook(SMASH, "cover_1");
    const targets = Object.values(look.man);
    expect(new Set(targets).size).toBe(targets.length);
    expect(targets).toEqual(expect.arrayContaining(["X", "Z"]));
  });
});

describe("flip", () => {
  it("mirrors players and strength and is its own inverse", () => {
    const f = flipPlay(JET);
    expect(f.formation.strength).toBe("left");
    expect(f.motion!.direction).toBe("right");
    expect(flipPlay(f).players).toEqual(JET.players);
  });
});

describe("quiz generation", () => {
  const plays = asQuiz();
  it("QB gets reads; receivers do not", () => {
    expect(typesForPositions(["QB"])).toContain("progression");
    expect(typesForPositions(["X"])).not.toContain("progression");
  });
  it("every question's answer is one of its choices and comes from play data", () => {
    for (const pos of ["QB", "X", "Z", "RB", "Y"]) {
      for (const play of plays) {
        for (const type of typesForPositions([pos])) {
          for (const q of questionsFor(type, play, plays, ctx([pos]), 7)) {
            const ids = q.choices.map((c) => c.id);
            if (Array.isArray(q.answer)) expect([...q.answer].sort()).toEqual([...ids].sort());
            else if (q.kind === "draw") expect(q.answer).toBe(q.diagram?.highlight); // drawn: the answer is whose line it is
            else expect(ids).toContain(q.answer);
            expect(q.explanation.length).toBeGreaterThan(0);
            expect(new Set(q.choices.map((c) => c.label)).size).toBe(q.choices.length);
          }
        }
      }
    }
  });
  it("assignment question for Z on Smash answers Hitch", () => {
    const [q] = questionsFor("assignment", plays[0]!, plays, ctx(["Z"]), 3);
    expect(q!.choices.find((c) => c.id === q!.answer)!.label).toMatch(/^Hitch/);
  });
  it("option decision follows the play's rules", () => {
    const qs = questionsFor("option_decision", plays[2]!, plays, ctx(["QB"]), 3);
    expect(qs.length).toBeGreaterThan(0);
    for (const q of qs) {
      const reaction = q.id.split(":")[2];
      const expected = ZONE_READ.option_details!.decisions.find((d) => d.reaction === reaction)!.action;
      expect(q.answer).toBe(expected);
      expect(isCorrect(q, expected)).toBe(true);
    }
  });
  it("progression order question grades order", () => {
    const [q] = questionsFor("progression", plays[0]!, plays, ctx(["QB"]), 3);
    expect(q!.kind).toBe("order");
    expect(isCorrect(q!, q!.answer)).toBe(true);
    expect(isCorrect(q!, [...(q!.answer as string[])].reverse())).toBe(false);
  });
  it("only uses plays it is given (approved only)", () => {
    const only = [plays[1]!];
    const qs = buildQuiz({ plays: only, ctx: ctx(["RB"]), state: [], now: new Date(), count: 10, mode: "mixed", seed: 1 });
    expect(qs.length).toBeGreaterThan(0);
    expect(new Set(qs.map((q) => q.playId))).toEqual(new Set(["p1"]));
  });
  it("candidates exist for a QB across the sample book", () => {
    expect(candidates(plays, ctx(["QB"])).length).toBeGreaterThan(8);
  });
});

describe("spaced repetition", () => {
  const now = new Date("2026-11-17T12:00:00Z");
  it("misses reset to box 0 and return soon; hits wait longer", () => {
    const miss = nextState({ playId: "a", type: "assignment", box: 3, dueAt: now, seen: 3, correct: 3 }, { playId: "a", type: "assignment" }, false, now);
    expect(miss.box).toBe(0);
    expect(miss.dueAt.getTime() - now.getTime()).toBeLessThan(3_600_000);
    const hit = nextState(undefined, { playId: "a", type: "assignment" }, true, now);
    expect(hit.box).toBe(1);
  });
  it("puts overdue missed plays first", () => {
    const plays = asQuiz();
    const state = [{ playId: "p3", type: "assignment" as const, box: 0, dueAt: new Date(now.getTime() - 86_400_000), seen: 2, correct: 0 }];
    const qs = buildQuiz({ plays, ctx: ctx(["Z"]), state, now, count: 5, mode: "assignment", seed: 2 });
    expect(qs[0]!.playId).toBe("p3");
  });
});

describe("extraction conversion", () => {
  it("turns pixels into yards and keeps unknowns", () => {
    const e: Extracted = {
      is_play: true,
      name: "ACE LT 63 STINGRAY",
      play_type: "pass",
      concept_name: "unknown",
      ball: { x: 500, y: 300 },
      formation: { name: "Ace Lt", personnel: "unknown", strength: "left", backfield_alignment: "unknown" },
      motion: null,
      players: [
        { id: "C", position: "C", x: 500, y: 300, on_ball: true, assignment_type: "unknown", route: null, block: null, path: null, notes: null },
        { id: "X", position: "X", x: 200, y: 300, on_ball: true, assignment_type: "route", route: { name: "Slant", depth_yards: null, break_direction: "in", notes: null }, block: null, path: [{ x: 200, y: 300 }, { x: 200, y: 280 }, { x: 260, y: 220 }], notes: null },
      ],
      run_details: null,
      option_details: null,
      pass_details: null,
      coaching_points: [],
      confidence: [{ path: "formation.name", level: "low" }],
    };
    const d = toPlayData(e, (x, y) => [(x - 500) / 10, (300 - y) / 10]);
    const x = d.players.find((p) => p.id === "X")!;
    expect(x.x).toBe(-30);
    expect(x.route!.name).toBe("slant");
    expect(x.route!.depth_yards).toBe(UNKNOWN);
    expect(x.route!.path!.at(-1)).toEqual([6, 8]);
    expect(d.field_confidence["formation.name"]).toBe("low");
  });
});

describe("formation drawings", () => {
  const at = (id: string, x: number, y: number, more: Partial<Player> = {}): Player => ({ id, position: id, x, y, on_ball: y === 0, side: "middle", split: null, assignment_type: "unknown", route: null, block: null, path: null, notes: null, ...more });
  const eleven = ["LT", "LG", "C", "RG", "RT", "X", "Y", "Z", "H", "QB", "RB"].map((id, i) => at(id, i - 5, 0));
  const lineup: PlayData = { ...emptyPlay("TRIPS RIGHT"), players: eleven };

  it("a lineup with no play type and no jobs is a formation, not a play", () => {
    expect(isFormationDrawing(lineup)).toBe(true);
    expect(isFormationDrawing({ ...lineup, play_type: "run" })).toBe(false);
    expect(isFormationDrawing({ ...lineup, players: eleven.slice(0, 6) })).toBe(false); // half a drawing
    expect(isFormationDrawing({ ...lineup, side: "defense" })).toBe(false);
  });

  it("any job makes it a play, unless the page reader said it's a formation", () => {
    const route = { name: "go", depth_yards: "unknown" as const, break_direction: "unknown" as const, notes: null, path: null };
    for (const job of [{ route }, { block: { type: "base", target: null, path: null } }, { path: [[0, 0], [0, 4]] as [number, number][] }]) {
      const drawn = { ...lineup, players: eleven.map((p) => (p.id === "X" ? { ...p, ...job } : p)) };
      expect(isFormationDrawing(drawn)).toBe(false);
      expect(isFormationDrawing(drawn, true)).toBe(true);
    }
    // a one-point "line" is a dot, not a job
    expect(isFormationDrawing({ ...lineup, players: eleven.map((p) => (p.id === "X" ? { ...p, path: [[0, 0]] as [number, number][] } : p)) })).toBe(true);
    // the reader can't make a play with a type into a formation
    expect(isFormationDrawing({ ...lineup, play_type: "pass" }, true)).toBe(false);
  });

  it("reads the formation's name off the drawing's label", () => {
    expect(formationNameFrom("PRO RIGHT (21 personnel)")).toBe("PRO RIGHT");
    expect(formationNameFrom("Trips  right, stack vs 4-3")).toBe("TRIPS RIGHT STACK");
  });
});

describe("laying plays out in groups", () => {
  const play = (name: string, facets: PlayFacets) => ({ name, facets });
  const v = (value: string, label = value) => [{ value, label }];
  const rows = [
    play("Shot", { yards: v("shot", "16+ yards (shot)"), good_vs: [...v("cover_3", "Cover 3"), ...v("cover_1", "Cover 1")], formation: v("TRIPS") }),
    play("Dive", { yards: v("short", "1-3 yards"), formation: v("ACE") }),
    play("Stick", { yards: v("medium", "4-7 yards"), good_vs: v("cover_3", "Cover 3"), formation: v("TRIPS") }),
    play("Untagged", {}),
  ];

  it("groups by a tag in its natural order, with untagged plays last", () => {
    const g = groupPlays(rows, "yards", "No yards tagged");
    expect(g.map((x) => x.label)).toEqual(["1-3 yards", "4-7 yards", "16+ yards (shot)", "No yards tagged"]);
    expect(g.at(-1)!.rows.map((r) => r.name)).toEqual(["Untagged"]);
    expect(g.at(-1)!.value).toBe("");
  });

  it("puts a play in every group it belongs to, and names go A to Z", () => {
    const g = groupPlays(rows, "good_vs", "None");
    expect(g.map((x) => [x.label, x.rows.map((r) => r.name)])).toEqual([
      ["Cover 1", ["Shot"]],
      ["Cover 3", ["Shot", "Stick"]],
      ["None", ["Dive", "Untagged"]],
    ]);
    expect(groupPlays(rows, "formation", "None").map((x) => x.label)).toEqual(["ACE", "TRIPS", "None"]);
    expect(groupPlays([rows[0]!], "formation", "None")).toHaveLength(1); // no empty "none" group
  });

  it("sets, keeps and clears the coach's tags", () => {
    const a = patchCallTags({}, { yards: "short", field: "boundary" });
    expect(a).toEqual({ yards: "short", field: "boundary" });
    expect(patchCallTags(a, { dir: "middle" })).toEqual({ yards: "short", field: "boundary", dir: "middle" });
    expect(patchCallTags(a, { yards: null })).toEqual({ field: "boundary" });
    expect(() => patchCallTags(a, { yards: "a mile" as never })).toThrow();
  });
});

describe("the game-day play sheet", () => {
  const v = (value: string, label = value) => [{ value, label }];
  const rows = [
    { id: "a", facets: { formation: v("trips", "TRIPS"), type: v("pass", "Pass") } },
    { id: "b", facets: { formation: v("ace", "ACE"), type: v("run", "Run") } },
    { id: "c", facets: { formation: v("trips", "TRIPS"), type: v("run", "Run"), yards: v("short", "1-3 yards") } },
    { id: "d", facets: {} },
  ];

  it("lays out a section per group, with every play on it", () => {
    const sheet = buildSheet(rows, "formation", "Other formations");
    expect(sheet.sections.map((s) => [s.name, s.playIds])).toEqual([
      ["ACE", ["b"]],
      ["TRIPS", ["a", "c"]],
      ["Other formations", ["d"]],
    ]);
    expect(new Set(sheet.sections.map((s) => s.id)).size).toBe(3);
    expect(offSheet(sheet, ["a", "b", "c", "d"])).toEqual([]);
    // by a tag only some plays have: the rest are in the last section, not lost
    expect(buildSheet(rows, "yards", "No yards tagged").sections.map((s) => s.playIds)).toEqual([["c"], ["a", "b", "d"]]);
  });

  it("is the coach's to change: his own sections, his own order", () => {
    let sheet = buildSheet(rows, "type", "No play type");
    sheet = addSection(sheet, "  3rd  and short ");
    const mine = sheet.sections.at(-1)!;
    expect(mine.name).toBe("3rd and short");
    expect(addSection(sheet, " ")).toBe(sheet);
    sheet = addPlay(addPlay(addPlay(sheet, mine.id, "c"), mine.id, "b"), mine.id, "c");
    expect(sheet.sections.at(-1)!.playIds).toEqual(["c", "b"]);
    sheet = movePlay(sheet, mine.id, "b", -1);
    expect(sheet.sections.at(-1)!.playIds).toEqual(["b", "c"]);
    expect(movePlay(sheet, mine.id, "b", -1).sections.at(-1)!.playIds).toEqual(["b", "c"]);
    sheet = moveSection(moveSection(moveSection(sheet, mine.id, -1), mine.id, -1), mine.id, -1);
    expect(sheet.sections[0]!.name).toBe("3rd and short");
    sheet = renameSection(sheet, mine.id, "Money downs");
    expect(renameSection(sheet, mine.id, "  ").sections[0]!.name).toBe("Money downs");
    // the band reads the sheet top to bottom, each call once
    expect(sheetOrder(sheet).slice(0, 2)).toEqual(["b", "c"]);
    expect(sheetOrder(sheet).sort()).toEqual(["a", "b", "c", "d"]);
    sheet = removePlay(sheet, mine.id, "b");
    expect(sheet.sections[0]!.playIds).toEqual(["c"]);
    expect(removeSection(sheet, mine.id).sections.some((s) => s.id === mine.id)).toBe(false);
  });

  it("only ever holds the plan's plays", () => {
    const sheet = { sections: [{ id: "s1", name: "Openers", playIds: ["a", "gone", "a", "b"] }, { id: "s1", name: "Shots", playIds: ["gone"] }] };
    const clean = cleanSheet(sheet, ["a", "b", "c"]);
    expect(clean.sections.map((s) => s.playIds)).toEqual([["a", "b"], []]);
    expect(clean.sections[0]!.id).not.toBe(clean.sections[1]!.id);
    expect(offSheet(clean, ["a", "b", "c"])).toEqual(["c"]);
    expect(cleanSheet(null, ["a"])).toEqual({ sections: [] });
  });
});

describe("play sheet sections that fill themselves", () => {
  const v = (value: string, label = value) => [{ value, label }];
  const U = (n: number) => `00000000-0000-4000-8000-00000000000${n}`;
  const plays = [
    { id: U(1), facets: { formation: v("TRIPS"), type: v("pass", "Pass") } },
    { id: U(2), facets: { formation: v("ACE"), type: v("run", "Run") } },
    { id: U(3), facets: { formation: v("TRIPS"), type: v("run", "Run") } },
    { id: U(4), facets: { formation: v("ACE"), type: v("pass", "Pass") } },
  ];

  it("a rule is every tag listed, any of its values", () => {
    expect(fitsRule(plays[0]!.facets, { formation: ["TRIPS", "BUNCH"], type: ["pass"] })).toBe(true);
    expect(fitsRule(plays[2]!.facets, { formation: ["TRIPS"], type: ["pass"] })).toBe(false);
    expect(fitsRule(plays[0]!.facets, {})).toBe(false);
    expect(ruleText({ formation: ["TRIPS", "BUNCH"], type: ["pass"] }, { type: { pass: "Pass" } })).toBe("Formation: TRIPS or BUNCH · Play type: Pass");
  });

  it("holds the plays that fit, in the coach's order first, less the ones he took out", () => {
    let sheet = sheetFromTemplate([{ name: "Runs", rule: { type: ["run"] } }, { name: "Red zone" }]);
    expect(resolveSheet(sheet, plays).sections.map((s) => s.playIds)).toEqual([[U(2), U(3)], []]);
    // he moves one up: the order becomes his, and a run added to the plan later still lands at the end
    sheet = movePlay(sheet, "s1", U(3), -1, resolveSheet(sheet, plays).sections[0]!.playIds);
    expect(sheet.sections[0]!.playIds).toEqual([U(3), U(2)]);
    const more = [...plays, { id: U(5), facets: { type: v("run", "Run") } }];
    expect(resolveSheet(sheet, more).sections[0]!.playIds).toEqual([U(3), U(2), U(5)]);
    // he takes one out: the rule doesn't put it back, until he adds it himself
    sheet = removePlay(sheet, "s1", U(2));
    expect(resolveSheet(sheet, more).sections[0]!.playIds).toEqual([U(3), U(5)]);
    sheet = addPlay(sheet, "s1", U(2));
    expect(resolveSheet(sheet, more).sections[0]!.playIds).toEqual([U(3), U(2), U(5)]);
    // a play he put there by hand stays though it doesn't fit; one no longer in the plan is not shown
    sheet = addPlay(sheet, "s1", U(1));
    expect(resolveSheet(sheet, plays.slice(0, 2)).sections[0]!.playIds).toEqual([U(2), U(1)]);
    // the rule survives a clean, and stopping it keeps what the section shows
    expect(cleanSheet(sheet, [U(1), U(2), U(3)]).sections[0]!.rule).toEqual({ type: ["run"] });
    const stopped = dropRule(sheet, "s1", [U(3), U(2)]);
    expect(stopped.sections[0]).toEqual({ id: "s1", name: "Runs", playIds: [U(3), U(2)] });
    expect(resolveSheet(stopped, more).sections[0]!.playIds).toEqual([U(3), U(2)]);
  });

  it("a sheet laid out from a grouping keeps each group's rule", () => {
    const sheet = buildSheet(plays, "formation", "Other formations");
    expect(sheet.sections.map((s) => s.rule)).toEqual([{ formation: ["ACE"] }, { formation: ["TRIPS"] }]);
    const later = [...plays, { id: U(6), facets: { formation: v("ACE") } }];
    expect(resolveSheet(sheet, later).sections[0]!.playIds).toEqual([U(2), U(4), U(6)]);
  });
});
