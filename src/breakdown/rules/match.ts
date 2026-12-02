/**
 * Naming a formation seen on film with the team's own word for it: the saved
 * formation whose skill players stand closest to where these players stand.
 * Used for our own film, and for opponent film too (their formation gets the
 * name of our nearest one, close but not exact), so how close the match was
 * is part of the answer.
 */
import type { PlayPoint } from "@/shared/field";
import { isLineman } from "@/shared/football";
import type { RoledPlayer } from "./formation";

export interface NamedLineup {
  name: string;
  players: Array<{ id: string; x: number; y: number }>;
}

/**
 * A player as read off the film, plus who he might be: the position letters the
 * roster gives the jersey number read on him. Absent when nobody knows who he
 * is, or when the number was not read with confidence.
 */
export interface KnownPlayer extends RoledPlayer {
  may?: string[];
}

/** Two saved formations with the same spots and different players in them. */
export interface Lookalike {
  name: string;
  /** the spots where the two put a different player: Z outside in ours, H in theirs */
  swaps: Array<{ x: number; y: number; ours: string; theirs: string }>;
  /** true when who the players are picked between the two; false means it is still a guess */
  settled: boolean;
}

export interface FormationMatch {
  name: string;
  /** how far each skill player is from his spot in the saved formation, yards on average */
  cost: number;
  /** the next closest formation, and its cost */
  runnerUp: { name: string; cost: number } | null;
  confidence: number;
  /** known players standing in a spot the roster says is not theirs */
  misplaced: number;
  /**
   * A saved formation that looks the same from the press box: "Trips Right" with
   * the Z outside and "Trey Right" with the H outside. Only who is standing where
   * tells them apart, so the name is a guess unless `settled`.
   */
  lookalike: Lookalike | null;
}

/** A player with no partner counts as this many yards off. */
const UNMATCHED = 6;
/**
 * Each known player in a spot that is not his adds this many yards to the
 * formation's average, enough on its own to decide between two lookalikes.
 * So only pass `may` for a jersey number read with confidence.
 */
const MISPLACED = 1.5;
/** Saved formations whose spots are this close, yards on average, differ only in who stands where. */
const SAME_SPOTS = 0.75;
/** The most a name can be trusted when a lookalike is still unsettled. */
const UNSETTLED_CAP = 0.3;

const sameLetter = (a: string, b: string) => a.trim().toUpperCase() === b.trim().toUpperCase();

/** Pair two sets of spots, closest first. */
function pairUp(a: PlayPoint[], b: PlayPoint[]) {
  const all: Array<{ i: number; j: number; d: number }> = [];
  a.forEach((p, i) => b.forEach((q, j) => all.push({ i, j, d: Math.hypot(p.x - q.x, p.y - q.y) })));
  all.sort((x, y) => x.d - y.d);
  const usedA = new Set<number>();
  const usedB = new Set<number>();
  const pairs: typeof all = [];
  for (const pair of all) {
    if (usedA.has(pair.i) || usedB.has(pair.j)) continue;
    usedA.add(pair.i);
    usedB.add(pair.j);
    pairs.push(pair);
  }
  return { pairs, left: Math.max(a.length, b.length) - pairs.length, n: Math.max(a.length, b.length) };
}

/** Average distance between two sets of spots, pairing closest first. */
export function lineupDistance(a: PlayPoint[], b: PlayPoint[]): number {
  if (!a.length || !b.length) return Infinity;
  const { pairs, left, n } = pairUp(a, b);
  return (pairs.reduce((t, p) => t + p.d, 0) + left * UNMATCHED) / n;
}

/**
 * The team's formation these players are lined up in, or null when the team has
 * saved none. Where they stand comes first; who they are (when known) breaks
 * ties between formations that put players in the same spots.
 */
export function matchFormation(players: KnownPlayer[], formations: NamedLineup[]): FormationMatch | null {
  const skill = players.filter((p) => p.role !== "center" && p.role !== "line");
  const ranked = formations
    .map((f) => {
      const spots = f.players.filter((p) => !isLineman(p.id));
      if (!skill.length || !spots.length) return null;
      const { pairs, left, n } = pairUp(skill, spots);
      const cost = (pairs.reduce((t, p) => t + p.d, 0) + left * UNMATCHED) / n;
      const misplaced = pairs.filter(({ i, j }) => {
        const may = skill[i]!.may;
        return !!may?.length && !may.some((m) => sameLetter(m, spots[j]!.id));
      }).length;
      return { name: f.name, spots, cost, misplaced, score: cost + MISPLACED * misplaced };
    })
    .filter((r): r is NonNullable<typeof r> => r !== null)
    .sort((a, b) => a.score - b.score);
  const best = ranked[0];
  if (!best) return null;
  const next = ranked[1] ?? null;

  let lookalike: Lookalike | null = null;
  for (const other of ranked.slice(1)) {
    if (lineupDistance(best.spots, other.spots) > SAME_SPOTS) continue;
    const swaps = pairUp(best.spots, other.spots)
      .pairs.filter(({ i, j }) => !sameLetter(best.spots[i]!.id, other.spots[j]!.id))
      .map(({ i, j }) => ({ x: best.spots[i]!.x, y: best.spots[i]!.y, ours: best.spots[i]!.id, theirs: other.spots[j]!.id }));
    if (!swaps.length) continue;
    lookalike = { name: other.name, swaps, settled: other.misplaced > best.misplaced };
    break;
  }

  // sure when everyone is within about a yard of his spot and no other formation is nearly as close
  const fit = Math.max(0, Math.min(1, 1 - (best.cost - 1) / 3));
  const clear = next ? Math.max(0, Math.min(1, (next.score - best.score) / 1.5)) : 1;
  let confidence = fit * clear;
  if (lookalike && !lookalike.settled) confidence = Math.min(confidence, UNSETTLED_CAP);
  return {
    name: best.name,
    cost: best.cost,
    runnerUp: next ? { name: next.name, cost: next.cost } : null,
    confidence,
    misplaced: best.misplaced,
    lookalike,
  };
}

/**
 * Who a jersey number could be: the positions the roster gives every active
 * player wearing it. Two players sharing a number share the answer, so it stays
 * honest rather than picking one.
 */
export function positionsByJersey(roster: Array<{ jersey: string | null; positions: string[]; active?: boolean }>): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const p of roster) {
    const n = p.jersey?.trim().replace(/^#/, "");
    if (!n || p.active === false) continue;
    const have = out.get(n) ?? [];
    for (const pos of p.positions) if (!have.some((h) => sameLetter(h, pos))) have.push(pos);
    out.set(n, have);
  }
  return out;
}
