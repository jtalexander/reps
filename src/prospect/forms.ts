/** Reading Prospect's forms. Pure: FormData in, typed input out. */
import type { PlanItem } from "./db/schema";
import type { Category } from "./metrics";

export const text = (fd: FormData, name: string) => String(fd.get(name) ?? "").trim();
export const num = (v: FormDataEntryValue | null | undefined): number | null => {
  const s = String(v ?? "").trim();
  if (!s) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
};
export const category = (v: unknown): Category => (v === "speed" ? "speed" : "strength");
export const dateOrNull = (fd: FormData, name: string) => text(fd, name) || null;

/** Height typed as feet and inches, in inches. */
export function heightIn(fd: FormData): number | null {
  const ft = num(fd.get("heightFt"));
  const inch = num(fd.get("heightInch")) ?? 0;
  return ft === null ? null : ft * 12 + inch;
}

/** Rows of a repeated group of inputs (every row sends every field, so they line up by position). */
function rows(fd: FormData, fields: readonly string[]): Array<Record<string, string>> {
  const columns = fields.map((f) => fd.getAll(f).map((v) => String(v).trim()));
  const length = Math.max(0, ...columns.map((c) => c.length));
  return Array.from({ length }, (_, i) => Object.fromEntries(fields.map((f, c) => [f, columns[c]![i] ?? ""])));
}

export function planItems(fd: FormData): PlanItem[] {
  return rows(fd, ["metricId", "exercise", "sets", "reps", "target"])
    .map((r) => ({ metricId: r.metricId || null, exercise: r.exercise!, sets: num(r.sets), reps: num(r.reps), target: r.target! }))
    .filter((r) => r.metricId || r.exercise);
}

export function workoutResults(fd: FormData) {
  return rows(fd, ["metricId", "exercise", "value", "sets", "reps"]).map((r) => ({ metricId: r.metricId || null, exercise: r.exercise!, value: num(r.value), sets: num(r.sets), reps: num(r.reps) }));
}
