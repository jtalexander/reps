"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { FACET_LABEL, GROUP_BY, type GroupBy, type PlayFacets } from "@/domain/facets";
import {
  addPlay,
  addSection,
  buildSheet,
  COMMON_SECTIONS,
  dropRule,
  resolveSheet,
  ruleText,
  sheetFromTemplate,
  type SheetTemplate,
  MAX_SECTIONS,
  movePlay,
  moveSection,
  offSheet,
  removePlay,
  removeSection,
  renameSection,
  sheetOrder,
  type PlaySheet,
} from "@/domain/play-sheet";
import { safeCall } from "@/lib/safe-call";
import { updatePlanAction } from "../actions";

type SheetPlay = { id: string; name: string; tags: string; approved: boolean; defense: boolean; facets: PlayFacets };

const BUILD_LABEL: Record<GroupBy, string> = { ...FACET_LABEL, concept: "Concept", good_vs: "Good against" };
const NO_GROUP: Record<GroupBy, string> = {
  formation: "Other formations",
  type: "No play type",
  good_vs: "Not tagged good against anything",
  yards: "No yards tagged",
  field: "Either side",
  direction: "No direction",
  concept: "No concept",
  personnel: "Other personnel",
};

const Arrow = ({ up }: { up?: boolean }) => (
  <svg width="14" height="14" viewBox="0 0 12 12" aria-hidden className={up ? "rotate-180" : ""}>
    <path d="M2 4l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.8" />
  </svg>
);
const icon = "inline-flex h-8 w-8 items-center justify-center border border-line disabled:opacity-30 hover:border-ink";

/**
 * The play sheet builder: lay the sections out from a grouping (or start
 * empty), then name, order and fill them. Every change saves.
 */
export function SheetBuilder({
  teamId,
  planId,
  canPrint,
  canEdit,
  initial,
  plays,
  layout,
}: {
  teamId: string;
  planId: string;
  canPrint: boolean;
  canEdit: boolean;
  /** the sheet as stored: rules and the coach's own order (shown worked out) */
  initial: PlaySheet;
  plays: SheetPlay[];
  /** the team's own layout, set up on "How you call it" */
  layout: SheetTemplate | null;
}) {
  const router = useRouter();
  const [sheet, setSheet] = useState(initial);
  const [saving, setSaving] = useState(false);
  const [note, setNote] = useState<{ text: string; bad?: boolean } | null>(null);
  const [sure, setSure] = useState<string | null>(null);
  const [newName, setNewName] = useState("");
  const byId = new Map(plays.map((p) => [p.id, p]));
  const planIds = plays.map((p) => p.id);
  // what the sheet reads today: sections with a rule hold the plays that fit
  const shown = resolveSheet(sheet, plays);
  const shownIds = (id: string) => shown.sections.find((x) => x.id === id)?.playIds ?? [];
  const waiting = offSheet(shown, planIds);
  const on = sheetOrder(shown).length;
  const labels = Object.fromEntries(GROUP_BY.map((g) => [g, Object.fromEntries(plays.flatMap((p) => (p.facets[g] ?? []).map((v) => [v.value, v.label])))]));

  const save = async (next: PlaySheet, text?: string) => {
    if (next === sheet) return;
    const before = sheet;
    setSheet(next);
    setSure(null);
    setSaving(true);
    const r = await safeCall(() => updatePlanAction(teamId, planId, { sheet: next }), "Saving the sheet");
    setSaving(false);
    if (!r.ok) {
      setSheet(before);
      return setNote({ text: r.error, bad: true });
    }
    setNote(text ? { text } : null);
    router.refresh();
  };
  const build = (by: GroupBy) => {
    if (sheet.sections.length && sure !== `build:${by}`) return setSure(`build:${by}`);
    void save(buildSheet(plays, by, NO_GROUP[by]), `Laid out by ${BUILD_LABEL[by].toLowerCase()}. Rename, reorder and add your own sections below.`);
  };
  const add = (name: string) => {
    void save(addSection(sheet, name));
    setNewName("");
  };
  const useLayout = () => {
    if (!layout?.length) return;
    if (sheet.sections.length && sure !== "layout") return setSure("layout");
    void save(sheetFromTemplate(layout), "Laid out your way. Sections with a rule fill themselves; fill the others by hand.");
  };
  const unused = COMMON_SECTIONS.filter((n) => !sheet.sections.some((s) => s.name.toLowerCase() === n.toLowerCase()));

  return (
    <div className="flex flex-col gap-4 pb-24">
      {canEdit && (
        <section className="card flex flex-col gap-3 p-4">
          <div className="flex flex-col gap-1">
            <span className="font-semibold">{sheet.sections.length ? "Lay it out again from" : "Start by laying it out from"}</span>
            <div className="flex flex-wrap gap-1">
              {layout && layout.length > 0 && (
                <button className={`px-2.5 py-1 text-sm font-semibold ${sure === "layout" ? "bg-warn-bg text-warn" : "bg-brand text-brand-ink"}`} disabled={saving} onClick={useLayout}>
                  {sure === "layout" ? "Replace the sheet with your layout?" : "Your layout"}
                </button>
              )}
              {GROUP_BY.map((g) => (
                <button key={g} className={`px-2.5 py-1 text-sm ${sure === `build:${g}` ? "bg-warn-bg font-semibold text-warn" : "border border-line bg-card hover:border-ink"}`} disabled={saving} onClick={() => build(g)}>
                  {sure === `build:${g}` ? `Replace the sheet with ${BUILD_LABEL[g].toLowerCase()}?` : BUILD_LABEL[g]}
                </button>
              ))}
            </div>
            <span className="text-xs text-muted">
              One section per group, with every play in the plan. Yards and boundary or field come from the tags you set on the install page.{" "}
              <Link href={`/t/${teamId}/plays/calling?plan=${planId}`} className="underline">
                {layout?.length ? "Change your layout by describing it" : "Or describe how you lay out your sheet, and Reps sets it up"}
              </Link>
              .
            </span>
          </div>
          <div className="flex flex-col gap-1 border-t border-line pt-3">
            <span className="font-semibold">Add your own section</span>
            <form
              className="flex gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                add(newName);
              }}
            >
              <input className="input flex-1" value={newName} maxLength={40} onChange={(e) => setNewName(e.target.value)} placeholder="e.g. Openers, 3rd and short, vs their blitz" aria-label="New section name" />
              <button className="btn btn-outline" disabled={saving || !newName.trim() || sheet.sections.length >= MAX_SECTIONS}>
                Add
              </button>
            </form>
            {unused.length > 0 && (
              <div className="flex flex-wrap gap-1">
                {unused.map((n) => (
                  <button key={n} className="border border-line px-2 py-0.5 text-xs hover:border-ink" disabled={saving || sheet.sections.length >= MAX_SECTIONS} onClick={() => add(n)}>
                    + {n}
                  </button>
                ))}
              </div>
            )}
          </div>
        </section>
      )}

      {sheet.sections.length === 0 ? (
        <p className="card p-6 text-center text-muted">No sections yet. Lay the sheet out from a grouping above, or add your own sections.</p>
      ) : (
        <div className="grid items-start gap-3 lg:grid-cols-2">
          {shown.sections.map((s, i) => {
            const rest = plays.filter((p) => !s.playIds.includes(p.id));
            return (
              <section key={s.id} className="card flex flex-col gap-2 p-3">
                <div className="flex items-center gap-1">
                  <input
                    key={s.name}
                    className="input min-w-0 flex-1 font-display text-xl"
                    defaultValue={s.name}
                    maxLength={40}
                    disabled={!canEdit}
                    aria-label="Section name"
                    onBlur={(e) => e.target.value.trim() && e.target.value.trim() !== s.name && save(renameSection(sheet, s.id, e.target.value))}
                    onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
                  />
                  {canEdit && (
                    <>
                      <button className={icon} disabled={saving || i === 0} aria-label={`Move ${s.name} up`} onClick={() => save(moveSection(sheet, s.id, -1))}>
                        <Arrow up />
                      </button>
                      <button className={icon} disabled={saving || i === sheet.sections.length - 1} aria-label={`Move ${s.name} down`} onClick={() => save(moveSection(sheet, s.id, 1))}>
                        <Arrow />
                      </button>
                    </>
                  )}
                </div>
                {s.rule && (
                  <p className="text-xs text-muted">
                    Fills itself: {ruleText(s.rule, labels)}.{" "}
                    {canEdit && (
                      <button className="underline" disabled={saving} onClick={() => save(dropRule(sheet, s.id, s.playIds))}>
                        Stop, keep these plays
                      </button>
                    )}
                  </p>
                )}
                {s.playIds.length === 0 ? (
                  <p className="text-sm text-muted">{s.rule ? "No play in the plan fits yet." : "No plays in this section yet."}</p>
                ) : (
                  <ol className="flex flex-col">
                    {s.playIds.map((id, k) => {
                      const p = byId.get(id);
                      if (!p) return null;
                      return (
                        <li key={id} className="flex items-center gap-2 border-t border-line py-1.5">
                          <span className="w-5 shrink-0 text-right text-xs text-muted">{k + 1}</span>
                          <span className="min-w-0 flex-1">
                            <Link href={`/t/${teamId}/plays/${p.id}`} className="font-semibold hover:underline">
                              {p.name}
                            </Link>
                            <span className="block truncate text-xs text-muted">
                              {p.tags || (p.defense ? "Defense" : "")}
                              {!p.approved && <span className="text-warn"> · not approved yet</span>}
                            </span>
                          </span>
                          {canEdit && (
                            <span className="flex shrink-0 gap-1">
                              <button className={icon} disabled={saving || k === 0} aria-label={`Move ${p.name} up`} onClick={() => save(movePlay(sheet, s.id, id, -1, shownIds(s.id)))}>
                                <Arrow up />
                              </button>
                              <button className={icon} disabled={saving || k === s.playIds.length - 1} aria-label={`Move ${p.name} down`} onClick={() => save(movePlay(sheet, s.id, id, 1, shownIds(s.id)))}>
                                <Arrow />
                              </button>
                              <button className={icon} disabled={saving} aria-label={`Take ${p.name} out of ${s.name}`} onClick={() => save(removePlay(sheet, s.id, id))}>
                                ×
                              </button>
                            </span>
                          )}
                        </li>
                      );
                    })}
                  </ol>
                )}
                {canEdit && (
                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-2">
                    {rest.length > 0 ? (
                      <select className="input w-auto max-w-full py-1 text-sm" value="" disabled={saving} aria-label={`Add a play to ${s.name}`} onChange={(e) => e.target.value && save(addPlay(sheet, s.id, e.target.value))}>
                        <option value="">+ Add a play…</option>
                        {rest.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <span className="text-xs text-muted">Every play in the plan is here.</span>
                    )}
                    <button className={`text-sm underline ${sure === `del:${s.id}` ? "text-bad" : "text-muted"}`} disabled={saving} onClick={() => (sure === `del:${s.id}` ? save(removeSection(sheet, s.id)) : setSure(`del:${s.id}`))}>
                      {sure === `del:${s.id}` ? "Yes, delete this section" : "Delete section"}
                    </button>
                  </div>
                )}
              </section>
            );
          })}
        </div>
      )}

      {sheet.sections.length > 0 && waiting.length > 0 && (
        <section className="card flex flex-col gap-2 border-warn p-3">
          <div>
            <span className="font-semibold">
              Not on the sheet · {waiting.length} play{waiting.length === 1 ? "" : "s"}
            </span>
            <span className="block text-xs text-muted">In the plan but in no section, so not on the wristband or the printed sheet.</span>
          </div>
          <ul className="flex flex-col">
            {waiting.map((id) => {
              const p = byId.get(id);
              if (!p) return null;
              return (
                <li key={id} className="flex flex-wrap items-center justify-between gap-2 border-t border-line py-1.5">
                  <span className="min-w-0">
                    <span className="font-semibold">{p.name}</span>
                    <span className="block text-xs text-muted">{p.tags}</span>
                  </span>
                  {canEdit && (
                    <select className="input w-auto py-1 text-sm" value="" disabled={saving} aria-label={`Put ${p.name} in a section`} onChange={(e) => e.target.value && save(addPlay(sheet, e.target.value, id))}>
                      <option value="">Put it in…</option>
                      {sheet.sections.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name}
                        </option>
                      ))}
                    </select>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      )}

      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-card/95 backdrop-blur">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
          <Link href={`/t/${teamId}/plays/wristband?plan=${planId}`} className={`btn btn-primary ${on ? "" : "pointer-events-none opacity-40"}`} aria-disabled={!on}>
            Wristband from this sheet
          </Link>
          {canPrint ? (
            <Link href={`/t/${teamId}/plays/print?plan=${planId}&format=callsheet`} className="text-sm font-semibold underline">
              Print the sheet
            </Link>
          ) : (
            <span className="cursor-not-allowed text-sm text-muted/60" title="Printing is turned off for your role. Ask your head coach." aria-disabled="true">
              Print the sheet
            </span>
          )}
          <span className={`text-sm ${note?.bad ? "text-bad" : "text-muted"}`} aria-live="polite">
            {saving ? "Saving…" : (note?.text ?? `${sheet.sections.length} section${sheet.sections.length === 1 ? "" : "s"} · ${on} of ${plays.length} plays on the sheet. Changes save as you make them.`)}
          </span>
        </div>
      </div>
    </div>
  );
}
