/** Breakdown milestone 0: the field standard, formation rules on anonymous players, and hand-marked frames. */
import { describe, expect, it } from "vitest";
import { score, sensitivity, readPlayers } from "@/breakdown/marking/evaluate";
import { MarkedFrameSchema, solveFrame, type Landmark } from "@/breakdown/marking/types";
import { readFormation } from "@/breakdown/rules/formation";
import { lineupFromRead } from "@/breakdown/rules/lineup";
import { genericFormation, genericFormationOf, genericPlay } from "@/breakdown/rules/name";
import { identify, jerseyOfTrack } from "@/breakdown/rules/identity";
import { lineupDistance, matchFormation } from "@/breakdown/rules/match";
import { positionsByJersey } from "@/shared/roster/rules";
import { gradeDrawing } from "@/domain/draw-grade";
import { emptyPlay } from "@/domain/play";
import { groupsOf } from "@/server/messages";
import { looksLike } from "@/server/teach-media";
import { can, permissionsFor, productOn, STANDARD } from "@/shared/access/permissions";
import { applyHomography, fromPlayFrame, lateralYards, NFHS_11, solveHomography, spotOf, toPlayFrame, type Homography, type LateralRef, type PlayPoint } from "@/shared/field";

const P = (x: number, y: number): PlayPoint => ({ x, y });
const LINE = [P(-2.6, -0.4), P(-1.3, -0.4), P(0, -0.3), P(1.3, -0.4), P(2.6, -0.4)];

const gunDoubles = [...LINE, P(-18, -0.3), P(-8, -1.8), P(8, -1.8), P(18, -0.3), P(0, -5), P(1.6, -5)];
const proIRight = [...LINE, P(3.9, -0.4), P(12, -1.8), P(-16, -0.3), P(0, -1.1), P(0, -4.2), P(0, -7)];
const tripsRight = [...LINE, P(-17, -0.3), P(6, -1.8), P(11, -1.8), P(18, -0.3), P(0, -5), P(-1.6, -5)];
const pistolWing = [...LINE, P(3.9, -0.4), P(5.2, -1.6), P(-16, -0.3), P(15, -1.8), P(0, -4), P(0, -7)];
const empty = [...LINE, P(-18, -0.3), P(-10, -1.8), P(6, -1.8), P(11, -1.8), P(18, -0.3), P(0, -5)];

describe("field standard", () => {
  it("NFHS hashes split the field in thirds", () => {
    expect(NFHS_11.width_yd).toBeCloseTo(53.333, 2);
    expect(lateralYards(NFHS_11, "near_hash")).toBeCloseTo(NFHS_11.width_yd / 3, 6);
    expect(lateralYards(NFHS_11, "far_hash")).toBeCloseTo((NFHS_11.width_yd * 2) / 3, 6);
  });

  it("play frame: x is the offense's right, y is downfield, whichever way they're going", () => {
    const ball = { along: 40, across: 20 };
    // going right in the picture: downfield is more yards along, their right hand is toward the camera
    expect(toPlayFrame({ along: 45, across: 15 }, ball, "right")).toEqual({ x: 5, y: 5 });
    // going left: downfield is fewer yards along, their right hand is away from the camera
    expect(toPlayFrame({ along: 35, across: 25 }, ball, "left")).toEqual({ x: 5, y: 5 });
    for (const dir of ["left", "right"] as const) {
      const back = toPlayFrame(fromPlayFrame({ x: -7, y: -3 }, ball, dir), ball, dir);
      expect(back.x).toBeCloseTo(-7);
      expect(back.y).toBeCloseTo(-3);
    }
  });

  it("the spot from the offense's side: yard line and hash", () => {
    const farHash = lateralYards(NFHS_11, "far_hash")!;
    // going right, the far sideline is on their left
    expect(spotOf({ along: 35, across: farHash }, "right", NFHS_11)).toMatchObject({ hash: "left", yard_line: "own 35" });
    expect(spotOf({ along: 35, across: farHash }, "left", NFHS_11)).toMatchObject({ hash: "right", yard_line: "opp 35" });
    expect(spotOf({ along: 50, across: NFHS_11.width_yd / 2 }, "left", NFHS_11)).toMatchObject({ hash: "middle", yard_line: "50" });
  });
});

/** A pretend sideline camera: field yards (along, across) to pixels, with real perspective. */
const CAMERA: Homography = [38, -14, 300, 1.5, -9, 900, 0.0004, -0.012, 1];
const shoot = (along: number, across: number) => applyHomography(CAMERA, [along, across]);

describe("picture to field", () => {
  const spots: Array<[number, LateralRef]> = [
    [30, "near_hash"],
    [30, "far_hash"],
    [45, "near_hash"],
    [45, "far_hash"],
    [40, "near_sideline"],
  ];

  it("recovers field positions from four or more known spots", () => {
    const pairs = spots.map(([along, ref]) => ({ from: shoot(along, lateralYards(NFHS_11, ref)!), to: [along, lateralYards(NFHS_11, ref)!] as const }));
    const h = solveHomography(pairs)!;
    expect(h).not.toBeNull();
    const [along, across] = applyHomography(h, shoot(37.5, 22));
    expect(along).toBeCloseTo(37.5, 4);
    expect(across).toBeCloseTo(22, 4);
  });

  it("refuses spots that can't fix the picture", () => {
    expect(solveHomography(spots.slice(0, 3).map(([a, r]) => ({ from: shoot(a, lateralYards(NFHS_11, r)!), to: [a, lateralYards(NFHS_11, r)!] })))).toBeNull();
    const oneLine = (["near_sideline", "near_hash", "far_hash", "far_sideline"] as const).map((r) => ({ from: shoot(30, lateralYards(NFHS_11, r)!), to: [30, lateralYards(NFHS_11, r)!] as const }));
    expect(solveHomography(oneLine)).toBeNull();
  });

  it("a marked frame comes out in play-frame yards and reads as the formation that was lined up", () => {
    for (const direction of ["left", "right"] as const) {
      const ball = { along: 38, across: lateralYards(NFHS_11, "near_hash")! };
      const click = (p: PlayPoint): [number, number] => {
        const f = fromPlayFrame(p, ball, direction);
        return shoot(f.along, f.across);
      };
      const landmarks: Landmark[] = spots.map(([along, ref]) => ({ px: shoot(along, lateralYards(NFHS_11, ref)!), along, ref }));
      const frame = MarkedFrameSchema.parse({ id: "f1", width: 1920, height: 1080, landmarks, direction, ball: click(P(0, 0)), offense: tripsRight.map(click) });
      const solved = solveFrame(frame, NFHS_11);
      if (!solved.ok) throw new Error(solved.reason);
      expect(solved.fitError).toBeLessThan(0.01);
      solved.offense.forEach((p, i) => {
        expect(p.x).toBeCloseTo(tripsRight[i]!.x, 1);
        expect(p.y).toBeCloseTo(tripsRight[i]!.y, 1);
      });
      expect(readFormation(solved.offense)).toMatchObject({ shape: "3x1", strength: "right" });
      expect(solved.spot.hash).toBe(direction === "right" ? "right" : "left");
    }
  });

  it("says what's missing instead of guessing", () => {
    const frame = MarkedFrameSchema.parse({ id: "f1", width: 1920, height: 1080 });
    expect(solveFrame(frame, NFHS_11)).toMatchObject({ ok: false });
  });
});

describe("formation rules", () => {
  it("gun doubles: 2x2, balanced, one back beside the quarterback, 10 personnel", () => {
    const r = readFormation(gunDoubles);
    expect(r).toMatchObject({ shape: "2x2", strength: "balanced", qb: "gun", backs: "right", personnel: "10" });
    expect(r.notes).toEqual([]);
    expect(r.confidence.shape).toBeGreaterThan(0.9);
  });

  it("pro I right: tight end side is strong, under center, two backs stacked, 21 personnel", () => {
    expect(readFormation(proIRight)).toMatchObject({ shape: "2x1", strength: "right", qb: "under_center", backs: "i", personnel: "21", receivers: { left: 1, right: 2 } });
  });

  it("trips right: 3x1 to the right, back left", () => {
    expect(readFormation(tripsRight)).toMatchObject({ shape: "3x1", strength: "right", qb: "gun", backs: "left", personnel: "10" });
  });

  it("pistol with a wing: the back behind the quarterback makes it pistol, the wing counts as a tight end", () => {
    const r = readFormation(pistolWing);
    expect(r).toMatchObject({ qb: "pistol", backs: "behind", personnel: "12", strength: "right" });
    expect(r.players.filter((p) => p.role === "wing")).toHaveLength(1);
  });

  it("empty: five out, nobody in the backfield", () => {
    expect(readFormation(empty)).toMatchObject({ shape: "3x2", backs: "empty", qb: "gun", personnel: "00" });
  });

  it("mirrors cleanly", () => {
    const mirrored = readFormation(tripsRight.map((p) => P(-p.x, p.y)));
    expect(mirrored).toMatchObject({ shape: "3x1", strength: "left", backs: "right" });
  });

  it("a close call lowers the confidence and a miscount is noted", () => {
    // the back drifts to the edge of the box: is he a back or a slot?
    const drifting = gunDoubles.map((p, i) => (i === 10 ? P(3.5, -5) : p));
    expect(readFormation(drifting).confidence.shape).toBeLessThan(0.3);
    const ten = readFormation(gunDoubles.slice(0, 10));
    expect(ten.notes.join(" ")).toMatch(/10 offensive players/);
    expect(ten.personnel).toBeNull();
  });
});

describe("the team's name for it", () => {
  const saved = [
    { name: "Doubles", players: gunDoubles.map((p, i) => ({ id: i < 5 ? ["LT", "LG", "C", "RG", "RT"][i]! : `S${i}`, x: p.x, y: p.y })) },
    { name: "Trips Right", players: tripsRight.map((p, i) => ({ id: i < 5 ? ["LT", "LG", "C", "RG", "RT"][i]! : `S${i}`, x: p.x, y: p.y })) },
  ];

  it("picks the saved formation the players are standing in, even a little off", () => {
    const nudged = tripsRight.map((p, i) => P(p.x + (i % 2 ? 0.6 : -0.6), p.y + 0.3));
    const m = matchFormation(readFormation(nudged).players, saved)!;
    expect(m.name).toBe("Trips Right");
    expect(m.cost).toBeLessThan(1);
    expect(m.confidence).toBeGreaterThan(0.8);
  });

  it("an unfamiliar lineup still gets the nearest name, with low confidence", () => {
    const m = matchFormation(readFormation(proIRight).players, saved)!;
    expect(m.cost).toBeGreaterThan(3);
    expect(m.confidence).toBeLessThan(0.4);
  });

  describe("same spots, different players (Z outside or H outside)", () => {
    const OL = ["LT", "LG", "C", "RG", "RT"];
    // tripsRight skill order: far left, inside slot, middle slot, outside right, QB, back
    const lineup = (name: string, ids: string[]) => ({ name, players: tripsRight.map((p, i) => ({ id: [...OL, ...ids][i]!, x: p.x, y: p.y })) });
    const zOut = lineup("Trips Right", ["X", "H", "Y", "Z", "QB", "RB"]);
    const hOut = lineup("Trey Right", ["X", "Z", "Y", "H", "QB", "RB"]);
    const outsideRight = (p: { x: number }) => p.x > 15;
    const seen = (may?: string[]) => readFormation(tripsRight).players.map((p) => (outsideRight(p) && may ? { ...p, may } : p));

    it("without knowing who anyone is, says it is a guess and which spots decide it", () => {
      const m = matchFormation(seen(), [zOut, hOut])!;
      expect(m.lookalike).not.toBeNull();
      expect(m.lookalike!.settled).toBe(false);
      expect(m.confidence).toBeLessThanOrEqual(0.3);
      const swaps = m.lookalike!.swaps.map((s) => [s.ours, s.theirs].sort().join("/"));
      expect(swaps).toEqual(["H/Z", "H/Z"]);
    });

    it("the Z read outside picks Trips Right; the H picks Trey Right", () => {
      const z = matchFormation(seen(["Z"]), [hOut, zOut])!;
      expect(z.name).toBe("Trips Right");
      expect(z.lookalike).toMatchObject({ name: "Trey Right", settled: true });
      expect(z.confidence).toBeGreaterThan(0.6);
      expect(z.misplaced).toBe(0);

      const h = matchFormation(seen(["h"]), [zOut, hOut])!;
      expect(h.name).toBe("Trey Right");
      expect(h.lookalike?.settled).toBe(true);
    });

    it("a player who plays both Z and H settles nothing", () => {
      const m = matchFormation(seen(["Z", "H"]), [zOut, hOut])!;
      expect(m.lookalike?.settled).toBe(false);
      expect(m.confidence).toBeLessThanOrEqual(0.3);
    });

    it("a different formation is not a lookalike", () => {
      const m = matchFormation(readFormation(tripsRight).players, [zOut, saved[0]!])!;
      expect(m.name).toBe("Trips Right");
      expect(m.lookalike).toBeNull();
    });

    it("a number read anywhere on the track, voted on the roster, settles the formation", () => {
      const roster = [
        { jersey: "12", positions: ["Z"] },
        { jersey: "4", positions: ["H"] },
        { jersey: "2", positions: ["X"] },
      ];
      const byJersey = positionsByJersey(roster);
      const numbers = roster.map((r) => r.jersey);
      // walking out of the huddle the number was clear; at the line, once misread as "1"
      const reads = [
        { t: 0.4, number: "12", confidence: 0.9 },
        { t: 0.6, number: "12", confidence: 0.8 },
        { t: 1.1, number: "#12", confidence: 0.7 },
        { t: 3.0, number: "1", confidence: 0.4 },
      ];
      const j = jerseyOfTrack(reads, numbers);
      expect(j.number).toBe("12");
      expect(j.confidence).toBeGreaterThan(0.8);
      expect(j.confidence).toBeLessThan(1);

      const players = readFormation(tripsRight).players;
      const trackOf = players.map((p, i) => (outsideRight(p) ? 77 : i < 5 ? null : 100 + i));
      const known = identify(players, trackOf, new Map([[77, j]]), byJersey);
      expect(known.filter((p) => p.may).map((p) => p.may)).toEqual([["Z"]]);
      expect(matchFormation(known, [hOut, zOut])!).toMatchObject({ name: "Trips Right", lookalike: { settled: true } });

      // one glimpse is not enough to call it
      const glimpse = jerseyOfTrack([{ t: 2, number: "4", confidence: 0.6 }], numbers);
      expect(glimpse.number).toBe("4");
      expect(glimpse.confidence).toBeLessThan(0.7);
      expect(identify(players, trackOf, new Map([[77, glimpse]]), byJersey).some((p) => p.may)).toBe(false);

      // torn between two roster numbers: not confident, and says which
      const torn = jerseyOfTrack([...reads.slice(0, 2), { t: 2, number: "4", confidence: 0.9 }, { t: 2.2, number: "4", confidence: 0.8 }], numbers);
      expect(torn.confidence).toBeLessThan(0.7);
      expect(torn.rival).not.toBeNull();

      // nothing on the roster read
      expect(jerseyOfTrack([{ t: 1, number: "88", confidence: 0.9 }], numbers)).toMatchObject({ number: null, confidence: 0 });
    });

    it("jersey numbers to positions from the roster, shared numbers merged", () => {
      const by = positionsByJersey([
        { jersey: "12", positions: ["Z"] },
        { jersey: "#4", positions: ["H", "RB"] },
        { jersey: "4", positions: ["h", "X"] },
        { jersey: "0", positions: ["QB"] },
        { jersey: "00", positions: ["Y"] },
        { jersey: "9", positions: ["X"], active: false },
        { jersey: null, positions: ["QB"] },
      ]);
      expect(Object.fromEntries(by)).toEqual({ "12": ["Z"], "4": ["H", "RB", "X"], "0": ["QB"], "00": ["Y"] });
    });
  });

  it("no saved formations, no name", () => {
    expect(matchFormation(readFormation(gunDoubles).players, [])).toBeNull();
    expect(lineupDistance([], [P(0, 0)])).toBe(Infinity);
  });

  it("scores each field on its own and counts blanks as unverified", () => {
    const ball = { along: 38, across: 26 };
    const landmarks: Landmark[] = (
      [
        [30, "near_hash"],
        [30, "far_hash"],
        [45, "near_hash"],
        [45, "far_hash"],
      ] as Array<[number, LateralRef]>
    ).map(([along, ref]) => ({ px: shoot(along, lateralYards(NFHS_11, ref)!), along, ref }));
    const frame = (id: string, lineup: PlayPoint[], expected: object) =>
      MarkedFrameSchema.parse({
        id,
        label: id,
        width: 1920,
        height: 1080,
        landmarks,
        ball: shoot(ball.along, ball.across),
        offense: lineup.map((p) => {
          const f = fromPlayFrame(p, ball, "right");
          return shoot(f.along, f.across);
        }),
        expected,
      });
    const report = score(
      [frame("one", tripsRight, { formation: "trips  right", shape: "3x1", strength: "right" }), frame("two", gunDoubles, { formation: "Doubles", shape: "3x1" }), frame("three", gunDoubles, {})],
      NFHS_11,
      saved,
    );
    const by = Object.fromEntries(report.fields.map((f) => [f.field, f]));
    expect(by.formation).toMatchObject({ right: 2, wrong: 0, unverified: 1 });
    expect(by.shape).toMatchObject({ right: 1, wrong: 1, unverified: 1 });
    expect(by.shape!.misses[0]).toMatchObject({ frame: "two", got: "2x2", expected: "3x1" });
    expect(by.strength).toMatchObject({ right: 1, wrong: 0, unverified: 2 });
  });

  it("noise: clean positions always agree, sloppy ones agree less", () => {
    const [clean, rough] = sensitivity([gunDoubles, tripsRight, proIRight], saved, [{ sigmaX: 0, sigmaY: 0 }, { sigmaX: 2, sigmaY: 1 }], 50, 7);
    expect(clean!.held.shape).toBe(1);
    expect(clean!.held.backs).toBe(1);
    expect(rough!.held.backs).toBeLessThan(1);
    expect(readPlayers(gunDoubles, saved).match?.name).toBe("Doubles");
  });
});

describe("a lineup for the play builder", () => {
  it("gives the eleven their usual letters, once each, on builder half yards", () => {
    const lineup = lineupFromRead(readFormation(proIRight));
    const ids = lineup.map((p) => p.id);
    expect(new Set(ids).size).toBe(11);
    expect(ids).toEqual(expect.arrayContaining(["LT", "LG", "C", "RG", "RT", "QB", "RB", "FB", "Y", "X", "Z"]));
    const by = Object.fromEntries(lineup.map((p) => [p.id, p]));
    expect(by.Y).toMatchObject({ on_ball: true, y: 0, side: "right" });
    expect(by.X!.x).toBeLessThan(0);
    expect(by.RB!.y).toBeLessThan(by.FB!.y);
    for (const p of lineup) {
      expect(p.x * 2).toBe(Math.round(p.x * 2));
      expect(p.route).toBeNull();
    }
  });

  it("spread: spare letters for the slots, the back is the running back", () => {
    const ids = lineupFromRead(readFormation(tripsRight)).map((p) => p.id);
    expect(new Set(ids).size).toBe(11);
    expect(ids).toEqual(expect.arrayContaining(["X", "Z", "H", "F", "QB", "RB"]));
  });
});

describe("plain names when nothing of ours fits", () => {
  it("names formations from their shape, in common terms", () => {
    expect(genericFormation(readFormation(tripsRight))).toEqual({ formation: "GUN TRIPS", dir: "RIGHT" });
    expect(genericFormation(readFormation(gunDoubles))).toEqual({ formation: "GUN DOUBLES", dir: "RIGHT" });
    expect(genericFormation(readFormation(proIRight))).toEqual({ formation: "I PRO", dir: "RIGHT" });
    expect(genericFormation(readFormation(empty)).formation).toBe("GUN EMPTY TRIPS");
    expect(genericFormation(readFormation(tripsRight.map((p) => P(-p.x, p.y))))).toEqual({ formation: "GUN TRIPS", dir: "LEFT" });
  });

  it("names a play from what was drawn, and says nothing before anything is drawn", () => {
    const lineup = lineupFromRead(readFormation(tripsRight));
    expect(genericFormationOf({ players: lineup })?.formation).toBe("GUN TRIPS");
    expect(genericPlay({ players: lineup })).toBeNull();
    const route = (name: string) => ({ name, depth_yards: "unknown" as const, break_direction: "unknown" as const, notes: null, path: null });
    const verts = lineup.map((p) => (["X", "Z", "H", "F"].includes(p.id) ? { ...p, assignment_type: "route" as const, route: route("go") } : p));
    expect(genericPlay({ players: verts })).toEqual({ play: "VERTICALS", playDir: "" });
    const combo = lineup.map((p) => (p.id === "Z" ? { ...p, assignment_type: "route" as const, route: route("hitch") } : p.id === "F" ? { ...p, assignment_type: "route" as const, route: route("corner") } : p));
    expect(genericPlay({ players: combo })).toEqual({ play: "HITCH-CORNER", playDir: "" });
    const run = lineup.map((p) => (p.id === "RB" ? { ...p, assignment_type: "carry" as const, path: [[2, 1], [8, 4]] as Array<[number, number]> } : p));
    expect(genericPlay({ players: run })).toEqual({ play: "OUTSIDE RUN", playDir: "RIGHT" });
  });
});

describe("strength the way the staff calls it", () => {
  // two receivers left, a tight end and one receiver right: the count is even, and it is 2x2
  const twinsOverTight = [...LINE, P(3.9, -0.4), P(14, -1.8), P(-16, -0.3), P(-9, -1.8), P(0, -5), P(1.6, -5)];
  // three receivers left, a lone tight end right
  const tripsAwayFromTight = [...LINE, P(3.9, -0.4), P(-17, -0.3), P(-11, -1.8), P(-6, -1.8), P(0, -5), P(1.6, -5)];

  it("by receivers (the default): more receivers wins, the tight end only breaks a tie", () => {
    expect(readFormation(twinsOverTight).strength).toBe("right");
    expect(readFormation(tripsAwayFromTight).strength).toBe("left");
  });

  it("by tight end: his side is strong even against three receivers", () => {
    expect(readFormation(tripsAwayFromTight, undefined, "tight_end").strength).toBe("right");
    // no tight end: falls back to the count
    expect(readFormation(tripsRight, undefined, "tight_end").strength).toBe("right");
  });
});

describe("roles and what a school has", () => {
  it("standard roles: the head coach does everything, an assistant can't print, view only changes nothing", () => {
    expect(can("owner", "team.manage")).toBe(true);
    expect(can("coordinator", "team.manage")).toBe(false);
    expect(can("coordinator", "playbook.print")).toBe(true);
    // an admin runs the team for the head coach: everything, and managing the team can't be taken away
    expect(STANDARD.admin).toEqual(STANDARD.owner);
    expect(can("admin", "team.manage", { admin: { "team.manage": false } })).toBe(true);
    expect(can("admin", "playbook.print", { admin: { "playbook.print": false } })).toBe(false);
    expect(can("coach", "playbook.edit")).toBe(true);
    expect(can("coach", "playbook.print")).toBe(false);
    expect(can("coach", "scout.print")).toBe(false);
    expect(STANDARD.viewer).toEqual([]);
  });

  it("a head coach can change a role, but never his own powers or who manages the team", () => {
    const overrides = { coach: { "playbook.print": true, "team.manage": true }, owner: { "playbook.print": false }, coordinator: { "scout.edit": false } } as const;
    expect(can("coach", "playbook.print", overrides)).toBe(true);
    expect(can("coach", "team.manage", overrides)).toBe(false);
    expect(can("owner", "playbook.print", overrides)).toBe(true);
    expect(can("coordinator", "scout.edit", overrides)).toBe(false);
    expect(permissionsFor("viewer", { viewer: { "results.view": true } })).toEqual(["results.view"]);
  });

  it("products: Install unless turned off, Breakdown only when recorded, trials end, Prospect only when recorded", () => {
    expect(productOn([], "install", "2026-11-28")).toBe(true);
    expect(productOn([], "breakdown", "2026-11-28")).toBe(false);
    const rows = [
      { product: "breakdown" as const, status: "trial" as const, plan: "module" as const, endsOn: "2026-12-01" },
      { product: "install" as const, status: "off" as const, plan: null, endsOn: null },
      { product: "prospect" as const, status: "active" as const, plan: "bundle" as const, endsOn: null },
    ];
    expect(productOn(rows, "breakdown", "2026-11-28")).toBe(true);
    expect(productOn(rows, "breakdown", "2026-12-02")).toBe(false);
    expect(productOn(rows, "install", "2026-11-28")).toBe(false);
    expect(productOn(rows, "prospect", "2026-11-28")).toBe(true);
    expect(productOn([], "prospect", "2026-11-28")).toBe(false);
  });
});

describe("grades and teaching media", () => {
  it("a drawn play earns full, half or no credit", () => {
    const route = { name: "out", depth_yards: 10, break_direction: "out" as const, notes: null, path: null };
    const z = { id: "Z", position: "Z", x: 14, y: 0, on_ball: true, side: "right" as const, split: null, assignment_type: "route" as const, route, block: null, path: null, notes: null };
    const play = { ...emptyPlay("TEST"), players: [z] };
    const pen = { style: "solid" as const, end: "arrow" as const };
    const draw = (pts: Array<[number, number]>) => gradeDrawing(play, "Z", { pts, pen });
    // a 10-yard out, drawn right
    expect(draw([[14, 0], [14, 10], [20, 10]])).toMatchObject({ correct: true, score: 1 });
    // the right route at the wrong depth: half
    expect(draw([[14, 0], [14, 4], [20, 4]])).toMatchObject({ correct: false, score: 0.5 });
    // a block instead of a route: nothing
    expect(gradeDrawing(play, "Z", { pts: [[14, 0], [14, 2]], pen: { style: "solid", end: "t" } })).toMatchObject({ correct: false, score: 0 });
  });

  it("an upload has to be the picture or video it says it is", () => {
    const bytes = (...b: number[]) => new Uint8Array([...b, ...new Array(16).fill(0)]);
    expect(looksLike("image/jpeg", bytes(0xff, 0xd8, 0xff, 0xe0))).toBe(true);
    expect(looksLike("image/png", bytes(0x89, 0x50, 0x4e, 0x47))).toBe(true);
    expect(looksLike("video/webm", bytes(0x1a, 0x45, 0xdf, 0xa3))).toBe(true);
    expect(looksLike("video/mp4", new Uint8Array([0, 0, 0, 0x20, ...[..."ftypisom"].map((c) => c.charCodeAt(0)), 0, 0, 0, 0]))).toBe(true);
    // a script renamed to a picture is refused, and so is a type that isn't on the list
    expect(looksLike("image/png", new TextEncoder().encode("<script>alert(1)</script>"))).toBe(false);
    expect(looksLike("image/svg+xml", bytes(0x3c, 0x73, 0x76, 0x67))).toBe(false);
  });
});

describe("messages", () => {
  it("a player belongs to the position groups his positions fall in", () => {
    expect(groupsOf(["X"])).toEqual(["WR"]);
    expect(groupsOf(["QB", "FS"])).toEqual(["QB", "DB"]);
    expect(groupsOf(["mike"])).toEqual(["LB"]);
    expect(groupsOf(["WATERBOY"])).toEqual([]);
  });

  it("an assistant coach answers messages by default; a view-only coach doesn't", () => {
    expect(can("coach", "messages.reply")).toBe(true);
    expect(can("viewer", "messages.reply")).toBe(false);
  });
});
