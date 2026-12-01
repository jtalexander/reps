import type { ReactNode } from "react";
import type { PlanItem } from "../db/schema";
import { CATEGORY_LABEL, formatValue, type Category } from "../metrics";
import { VerifiedMark } from "./progress";

const day = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
const today = () => new Date().toISOString().slice(0, 10);
const WHO = { player: "the player", staff: "staff", trainer: "trainer" } as const;

interface MetricLite {
  id: string;
  label: string;
  unit: string;
  category: Category;
}
interface PlanLite {
  id: string;
  name: string;
  kind: Category;
  notes: string;
  items: PlanItem[];
  active: boolean;
  startsOn: string | null;
  endsOn: string | null;
}

/** A plan as the player reads it. */
export function PlanCard({ plan, children }: { plan: PlanLite; children?: ReactNode }) {
  return (
    <div className={`card flex flex-col gap-2 p-4 ${plan.active ? "" : "opacity-60"}`}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-lg">{plan.name}</h3>
        <span className="font-label text-xs tracking-widest text-muted uppercase">
          {CATEGORY_LABEL[plan.kind]}
          {plan.active ? "" : " · paused"}
        </span>
      </div>
      {(plan.startsOn || plan.endsOn) && (
        <p className="text-sm text-muted">
          {plan.startsOn ? day(plan.startsOn) : "Now"} to {plan.endsOn ? day(plan.endsOn) : "open-ended"}
        </p>
      )}
      {plan.notes && <p className="text-sm whitespace-pre-line">{plan.notes}</p>}
      {plan.items.length > 0 && (
        <ul className="flex flex-col text-sm">
          {plan.items.map((item, i) => (
            <li key={i} className="flex flex-wrap justify-between gap-x-3 border-t border-line py-1.5">
              <span className="font-semibold">{item.exercise}</span>
              <span className="text-muted">{[item.sets && item.reps ? `${item.sets} × ${item.reps}` : item.sets ? `${item.sets} sets` : item.reps ? `${item.reps} reps` : "", item.target && `goal ${item.target}`].filter(Boolean).join(" · ")}</span>
            </li>
          ))}
        </ul>
      )}
      {children}
    </div>
  );
}

/**
 * Log one workout: a row for each exercise in the player's plans of this
 * kind, each of the team's measurables, and a few blank rows. Only rows with
 * a number are saved. Works without JavaScript and on a phone.
 */
export function WorkoutForm({ action, kind, metrics, plans, children, submit = "Save workout" }: { action: (fd: FormData) => void | Promise<void>; kind: Category; metrics: MetricLite[]; plans: PlanLite[]; children?: ReactNode; submit?: string }) {
  const mine = metrics.filter((m) => m.category === kind);
  const active = plans.filter((p) => p.kind === kind && p.active);
  const seen = new Set<string>();
  const rows: Array<{ metricId: string; exercise: string; unit: string; hint: string }> = [];
  for (const plan of active)
    for (const item of plan.items) {
      const key = item.metricId ?? item.exercise.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      const metric = mine.find((m) => m.id === item.metricId);
      rows.push({ metricId: metric?.id ?? "", exercise: item.exercise, unit: metric?.unit ?? "", hint: [item.sets && item.reps ? `${item.sets} × ${item.reps}` : "", item.target && `goal ${item.target}`].filter(Boolean).join(" · ") });
    }
  for (const m of mine) if (!seen.has(m.id)) rows.push({ metricId: m.id, exercise: m.label, unit: m.unit, hint: "" });
  return (
    <form action={action} className="flex flex-col gap-4">
      <input type="hidden" name="kind" value={kind} />
      <div className="flex flex-wrap gap-3">
        <label className="flex flex-col gap-1">
          <span className="label">Day</span>
          <input type="date" name="performedOn" defaultValue={today()} max={today()} className="input" required />
        </label>
        {active.length > 0 && (
          <label className="flex min-w-40 flex-1 flex-col gap-1">
            <span className="label">Plan</span>
            <select name="planId" className="input" defaultValue={active[0]!.id}>
              {active.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
              <option value="">Not part of a plan</option>
            </select>
          </label>
        )}
      </div>
      <p className="text-sm text-muted">Fill in what you did. Leave the rest blank.</p>
      <ul className="flex flex-col gap-2">
        {rows.map((r, i) => (
          <li key={i} className="card grid grid-cols-[1fr_1fr_1fr] items-end gap-2 p-3">
            <div className="col-span-3 flex flex-wrap items-baseline justify-between gap-x-3">
              <span className="font-semibold">{r.exercise}</span>
              {r.hint && <span className="text-xs text-muted">{r.hint}</span>}
            </div>
            <input type="hidden" name="metricId" value={r.metricId} />
            <input type="hidden" name="exercise" value={r.exercise} />
            <Field name="value" label={r.unit ? `Result (${r.unit})` : "Result"} step="0.01" />
            <Field name="sets" label="Sets" step="1" />
            <Field name="reps" label="Reps" step="1" />
          </li>
        ))}
        {[0, 1, 2].map((i) => (
          <li key={`free-${i}`} className="card grid grid-cols-[1fr_1fr_1fr] items-end gap-2 p-3">
            <input type="hidden" name="metricId" value="" />
            <label className="col-span-3 flex flex-col gap-1">
              <span className="label">Another exercise</span>
              <input name="exercise" className="input" maxLength={60} placeholder="Pull-ups" />
            </label>
            <Field name="value" label="Result" step="0.01" />
            <Field name="sets" label="Sets" step="1" />
            <Field name="reps" label="Reps" step="1" />
          </li>
        ))}
      </ul>
      <label className="flex flex-col gap-1">
        <span className="label">Notes</span>
        <textarea name="notes" rows={2} maxLength={600} className="input py-2" />
      </label>
      {children}
      <button className="btn btn-accent min-h-12 text-base">{submit}</button>
    </form>
  );
}

function Field({ name, label, step }: { name: string; label: string; step: string }) {
  return (
    <label className="flex min-w-0 flex-col gap-1">
      <span className="text-xs text-muted">{label}</span>
      <input name={name} type="number" inputMode="decimal" min="0" step={step} className="input min-w-0" />
    </label>
  );
}

interface ResultLite {
  id: string;
  exercise: string;
  value: number | null;
  unit: string;
  sets: number | null;
  reps: number | null;
  verifiedAt: Date | null;
  verifiedByName: string | null;
}
interface WorkoutLite {
  id: string;
  kind: Category;
  performedOn: string;
  notes: string;
  loggedByRole: "player" | "staff" | "trainer";
  loggedByName: string;
  results: ResultLite[];
}

/** Workouts, newest first, each with what was done. `resultAction` adds a control beside a result (a trainer's Verify). */
export function WorkoutList({ workouts, empty, workoutAction, resultAction }: { workouts: WorkoutLite[]; empty: string; workoutAction?: (w: WorkoutLite) => ReactNode; resultAction?: (w: WorkoutLite, r: ResultLite) => ReactNode }) {
  if (workouts.length === 0) return <p className="card p-4 text-sm text-muted">{empty}</p>;
  return (
    <ul className="flex flex-col gap-2">
      {workouts.map((w) => (
        <li key={w.id} className="card flex flex-col gap-2 p-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h3 className="text-lg">
              {day(w.performedOn)} · {CATEGORY_LABEL[w.kind]}
            </h3>
            <span className="text-xs text-muted">
              Logged by {WHO[w.loggedByRole]}
              {w.loggedByRole !== "player" && w.loggedByName ? ` (${w.loggedByName})` : ""}
            </span>
          </div>
          <ul className="flex flex-col text-sm">
            {w.results.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-t border-line py-1.5">
                <span className="font-semibold">{r.exercise}</span>
                <span className="flex flex-wrap items-center gap-2 tabular-nums">
                  {[r.value !== null ? formatValue(r.value, r.unit) : "", r.sets && r.reps ? `${r.sets} × ${r.reps}` : r.sets ? `${r.sets} sets` : r.reps ? `${r.reps} reps` : ""].filter(Boolean).join(" · ")}
                  <VerifiedMark verified={Boolean(r.verifiedAt)} />
                  {resultAction?.(w, r)}
                </span>
              </li>
            ))}
          </ul>
          {w.notes && <p className="text-sm whitespace-pre-line text-muted">{w.notes}</p>}
          {workoutAction?.(w)}
        </li>
      ))}
    </ul>
  );
}
