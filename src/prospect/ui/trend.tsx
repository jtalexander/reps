import { formatValue, type Better, type Point } from "../metrics";

/**
 * A measurable over time: one line, a dot per number. Verified numbers are
 * solid dots, reported ones hollow, so the difference survives without color.
 * The chart always rises when the player improves (times are flipped).
 */
export function Trend({ points, better, unit, label }: { points: Point[]; better: Better; unit: string; label: string }) {
  if (points.length < 2) return null;
  const W = 240;
  const H = 56;
  const PAD = 6;
  const values = points.map((p) => p.value);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const x = (i: number) => PAD + (i * (W - PAD * 2)) / (points.length - 1);
  const y = (v: number) => {
    const t = (v - min) / span;
    return PAD + (better === "higher" ? 1 - t : t) * (H - PAD * 2);
  };
  const first = points[0]!;
  const last = points[points.length - 1]!;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="h-14 w-full max-w-xs" role="img" aria-label={`${label}: ${formatValue(first.value, unit)} on ${first.on} to ${formatValue(last.value, unit)} on ${last.on}`}>
      <polyline points={points.map((p, i) => `${x(i)},${y(p.value)}`).join(" ")} fill="none" stroke="var(--muted)" strokeWidth="1.5" />
      {points.map((p, i) => (
        <circle key={i} cx={x(i)} cy={y(p.value)} r="3.5" fill={p.verified ? "var(--brand)" : "var(--card)"} stroke="var(--brand)" strokeWidth="1.5">
          <title>{`${formatValue(p.value, unit)} · ${p.on}${p.verified ? " · verified" : ""}`}</title>
        </circle>
      ))}
    </svg>
  );
}
