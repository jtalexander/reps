/**
 * Who a tracked player is, from the jersey numbers read on him.
 *
 * A number is usually readable only some of the time: walking out of the
 * huddle, turning toward the camera, close to it. So every read anywhere in the
 * clip counts, and the track's number is a vote. Only numbers on the roster can
 * win (picking among 25 numbers is far easier than reading any number); reads
 * of numbers nobody wears still count against the winner, because they are the
 * reader's mistakes ("1" for "11").
 *
 * The engine reports reads; this decides. See `services/vision-engine`
 * (`Track.jersey_reads`).
 */
import type { RoledPlayer } from "./formation";
import type { KnownPlayer } from "./match";

export interface JerseyRead {
  t: number;
  number: string;
  confidence: number;
}

export interface TrackJersey {
  number: string | null;
  /** 0 to 1: the winner's share of all reads, scaled down when there were few */
  confidence: number;
  /** the next most-read roster number, when there was one */
  rival: string | null;
  reads: number;
}

/** Summed read confidence needed before a vote is trusted at full weight: about three good reads. */
const ENOUGH = 2.5;
/** A number is used to tell formations apart only at or above this. */
export const IDENTITY_MIN_CONFIDENCE = 0.7;

export const jerseyKey = (n: string) => n.trim().replace(/^#/, "");

/** The number a track wears, voting over every read; null when nothing on the roster was read. */
export function jerseyOfTrack(reads: JerseyRead[], rosterNumbers: Iterable<string>): TrackJersey {
  const roster = new Set([...rosterNumbers].map(jerseyKey));
  const votes = new Map<string, number>();
  let total = 0;
  for (const r of reads) {
    const w = Math.max(0, Math.min(1, r.confidence));
    if (!w) continue;
    total += w;
    const n = jerseyKey(r.number);
    if (roster.has(n)) votes.set(n, (votes.get(n) ?? 0) + w);
  }
  const ranked = [...votes.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  const top = ranked[0];
  if (!top) return { number: null, confidence: 0, rival: null, reads: reads.length };
  const share = top[1] / total;
  const evidence = Math.min(1, total / ENOUGH);
  return { number: top[0], confidence: share * evidence, rival: ranked[1]?.[0] ?? null, reads: reads.length };
}

/**
 * Players for the formation matcher, each with the positions the roster gives
 * his number when that number was read with confidence. `trackOf[i]` is the
 * track behind `players[i]` (readFormation keeps the order it was given).
 */
export function identify(
  players: RoledPlayer[],
  trackOf: Array<number | null>,
  jerseys: Map<number, TrackJersey>,
  byJersey: Map<string, string[]>,
  minConfidence = IDENTITY_MIN_CONFIDENCE,
): KnownPlayer[] {
  return players.map((p, i) => {
    const track = trackOf[i];
    const j = track == null ? undefined : jerseys.get(track);
    const may = j?.number && j.confidence >= minConfidence ? byJersey.get(j.number) : undefined;
    return may?.length ? { ...p, may } : p;
  });
}
