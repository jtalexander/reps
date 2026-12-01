import { CATEGORY_LABEL, formatValue, progress, sourceLabel, type Progress as P } from "../metrics";
import type { MetricSeries } from "../publish";
import { Trend } from "./trend";

const day = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });

export function VerifiedMark({ verified }: { verified: boolean }) {
  return verified ? (
    <span className="inline-flex items-center gap-1 rounded bg-ok-bg px-1.5 py-0.5 text-xs font-semibold text-ok">
      <span aria-hidden>✓</span> Verified
    </span>
  ) : null;
}

/** One measurable: where it started, where it is, and who stands behind the latest number. */
export function MeasurableCard({ label, unit, better, pr, category }: { label: string; unit: string; better: "higher" | "lower"; pr: P; category?: string }) {
  const moved = pr.points.length > 1 && pr.improvement !== 0;
  return (
    <div className="card flex flex-col gap-2 p-4">
      <div className="flex items-baseline justify-between gap-3">
        <h3 className="text-lg">{label}</h3>
        {category && <span className="font-label text-xs tracking-widest text-muted uppercase">{category}</span>}
      </div>
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <span className="text-3xl font-bold tabular-nums">{formatValue(pr.latest.value, unit)}</span>
        <VerifiedMark verified={pr.latest.verified} />
        {moved && (
          <span className={`text-sm font-semibold ${pr.improvement > 0 ? "text-ok" : "text-muted"}`}>
            {pr.improvement > 0 ? "Improved" : "Off"} {formatValue(Math.abs(pr.improvement), unit)} since {day(pr.first.on)}
          </span>
        )}
      </div>
      <p className="text-sm text-muted">
        {day(pr.latest.on)} · {sourceLabel(pr.latest)}
        {pr.latest.verified && pr.latest.verifiedAt ? ` on ${day(pr.latest.verifiedAt)}` : ""}
      </p>
      <Trend points={pr.points} better={better} unit={unit} label={label} />
      {pr.bestVerified && !pr.latest.verified && (
        <p className="text-sm text-muted">
          Best verified: <b className="text-ink">{formatValue(pr.bestVerified.value, unit)}</b> on {day(pr.bestVerified.on)} ({sourceLabel(pr.bestVerified)})
        </p>
      )}
      {pr.points.length > 1 && (
        <details className="text-sm">
          <summary className="cursor-pointer text-muted">All {pr.points.length} numbers</summary>
          <ul className="mt-2 flex flex-col gap-1">
            {[...pr.points].reverse().map((p, i) => (
              <li key={i} className="flex flex-wrap justify-between gap-x-3 border-t border-line pt-1">
                <span className="tabular-nums">
                  <b>{formatValue(p.value, unit)}</b> · {day(p.on)}
                </span>
                <span className="text-muted">{sourceLabel(p)}</span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

/** A player's progress on every measurable that has numbers. */
export function ProgressList({ series, empty }: { series: MetricSeries[]; empty: string }) {
  const cards = series.flatMap((s) => {
    const pr = progress(s.points, s.better);
    return pr ? [{ s, pr }] : [];
  });
  if (cards.length === 0) return <p className="card p-4 text-sm text-muted">{empty}</p>;
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {cards.map(({ s, pr }) => (
        <MeasurableCard key={s.metricId} label={s.label} unit={s.unit} better={s.better} pr={pr} category={CATEGORY_LABEL[s.category]} />
      ))}
    </div>
  );
}
