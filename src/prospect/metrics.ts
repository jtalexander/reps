/**
 * Measurables: what a team tracks, and how a player's numbers move over time.
 * Pure. The list a team uses lives in the database (prospect_metrics); the
 * presets here only seed it, so another sport is another preset, not a code
 * change.
 */

export type Category = "strength" | "speed";
export const CATEGORIES: readonly Category[] = ["strength", "speed"];
export const CATEGORY_LABEL: Record<Category, string> = { strength: "Strength", speed: "Speed" };
export type Better = "higher" | "lower";
export type Source = "player" | "staff" | "trainer";

export interface MetricPreset {
  key: string;
  label: string;
  unit: string;
  category: Category;
  better: Better;
}

/** Starting measurables by sport. A team edits its own copy afterwards. */
export const PRESETS: Record<string, readonly MetricPreset[]> = {
  football: [
    { key: "bench", label: "Bench press", unit: "lb", category: "strength", better: "higher" },
    { key: "squat", label: "Squat", unit: "lb", category: "strength", better: "higher" },
    { key: "power_clean", label: "Power clean", unit: "lb", category: "strength", better: "higher" },
    { key: "deadlift", label: "Deadlift", unit: "lb", category: "strength", better: "higher" },
    { key: "bench_225", label: "225 bench reps", unit: "reps", category: "strength", better: "higher" },
    { key: "forty", label: "40-yard dash", unit: "sec", category: "speed", better: "lower" },
    { key: "ten_split", label: "10-yard split", unit: "sec", category: "speed", better: "lower" },
    { key: "shuttle", label: "Pro shuttle (5-10-5)", unit: "sec", category: "speed", better: "lower" },
    { key: "three_cone", label: "3-cone drill", unit: "sec", category: "speed", better: "lower" },
    { key: "vertical", label: "Vertical jump", unit: "in", category: "speed", better: "higher" },
    { key: "broad", label: "Broad jump", unit: "in", category: "speed", better: "higher" },
  ],
};
export const presetFor = (sport: string): readonly MetricPreset[] => PRESETS[sport] ?? [];

/** A key for a measurable a coach adds: "Hang Clean" -> "hang_clean". */
export const metricKey = (label: string) =>
  label
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 40);

export interface Point {
  value: number;
  /** YYYY-MM-DD */
  on: string;
  source: Source;
  verified: boolean;
  verifiedBy?: string | null;
  verifiedOrg?: string | null;
  verifiedAt?: string | null;
}

export interface Progress {
  points: Point[];
  first: Point;
  latest: Point;
  best: Point;
  /** latest minus first, signed so that a positive number is always an improvement */
  improvement: number;
  /** the best number a trainer verified, if any */
  bestVerified: Point | null;
}

const beats = (a: number, b: number, better: Better) => (better === "higher" ? a > b : a < b);

/** A player's history on one measurable, oldest first. Null when there is nothing to show. */
export function progress(points: Point[], better: Better): Progress | null {
  const sorted = points.filter((p) => Number.isFinite(p.value)).sort((a, b) => a.on.localeCompare(b.on));
  const first = sorted[0];
  const latest = sorted[sorted.length - 1];
  if (!first || !latest) return null;
  const pick = (list: Point[]) => list.reduce<Point | null>((top, p) => (!top || beats(p.value, top.value, better) ? p : top), null);
  const raw = latest.value - first.value;
  return {
    points: sorted,
    first,
    latest,
    best: pick(sorted)!,
    improvement: round(better === "higher" ? raw : -raw),
    bestVerified: pick(sorted.filter((p) => p.verified)),
  };
}

const round = (n: number) => Math.round(n * 100) / 100;

/** "4.62 sec", "285 lb", "32 in". Times keep two decimals; everything else drops trailing zeros. */
export function formatValue(value: number, unit: string): string {
  const n = unit === "sec" ? value.toFixed(2) : String(round(value));
  return unit ? `${n} ${unit}` : n;
}

/** 74 -> 6'2" */
export function formatHeight(inches: number | null | undefined): string {
  if (!inches || inches < 36 || inches > 96) return "";
  return `${Math.floor(inches / 12)}'${inches % 12}"`;
}

/** Who a number came from, in the words shown beside it. */
export function sourceLabel(p: Pick<Point, "source" | "verified" | "verifiedBy" | "verifiedOrg">): string {
  if (p.verified) return `Verified by ${[p.verifiedBy, p.verifiedOrg].filter(Boolean).join(", ") || "a trainer"}`;
  return p.source === "player" ? "Self-reported" : p.source === "trainer" ? "Reported by a trainer" : "Reported by staff";
}
