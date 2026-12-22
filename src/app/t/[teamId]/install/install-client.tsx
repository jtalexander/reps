"use client";
import Form from "next/form";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { PlaySvg } from "@/components/play-svg";
import type { PlayData } from "@/domain/play";
import { safeCall } from "@/lib/safe-call";
import { DIRECTIONS, FIELD_SIDES, YARDS, type CallTagsPatch } from "@/domain/call-tags";
import { setCallTagsAction, setInstallNameAction, setPlaysInstallAction } from "../teach/actions";

/** The install's name: "Week 7: Eagles". */
export function InstallName({ teamId, name }: { teamId: string; name: string | null }) {
  const router = useRouter();
  const [value, setValue] = useState(name ?? "");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const changed = value.trim() !== (name ?? "");
  return (
    <form
      className="flex flex-col gap-1"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setMsg(null);
        const r = await safeCall(() => setInstallNameAction(teamId, value), "Saving the name");
        setBusy(false);
        if (!r.ok) return setMsg(r.error);
        setValue(r.name ?? "");
        setMsg("Saved.");
        router.refresh();
      }}
    >
      <label className="label" htmlFor="install-name">
        Name this install
      </label>
      <div className="flex gap-2">
        <input
          id="install-name"
          className="input flex-1"
          value={value}
          maxLength={60}
          placeholder="e.g. Week 7: Eagles"
          onChange={(e) => {
            setValue(e.target.value);
            setMsg(null);
          }}
        />
        <button className="btn btn-primary" disabled={busy || !changed}>
          {busy ? "Saving…" : "Save"}
        </button>
      </div>
      <span className={`text-xs ${msg && msg !== "Saved." ? "text-bad" : "text-muted"}`}>{msg ?? "Your players see it on their Study page."}</span>
    </form>
  );
}

export type FilterOption = { value: string; label: string; n: number };

/** Formation, motion, concept and type: picking one shows the plays that fit right away. */
export function Filters({
  teamId,
  current,
  keep,
  formations,
  motions,
  concepts,
  types,
}: {
  teamId: string;
  current: { formation: string; motion: string; concept: string; type: string; q: string };
  /** the grouping and view, kept when a filter changes */
  keep: Record<string, string>;
  formations: FilterOption[];
  motions: FilterOption[];
  concepts: FilterOption[];
  types: FilterOption[];
}) {
  const any = Object.values(current).some(Boolean);
  const select = (name: string, label: string, all: string, opts: FilterOption[], value: string) => (
    <label className="flex min-w-0 flex-col gap-1">
      <span className="label">{label}</span>
      <select name={name} defaultValue={value} className="input" onChange={(e) => e.currentTarget.form?.requestSubmit()}>
        <option value="">{all}</option>
        {opts.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label} ({o.n})
          </option>
        ))}
      </select>
    </label>
  );
  return (
    <Form action={`/t/${teamId}/install`} className="flex flex-col gap-2" key={JSON.stringify(current)}>
      {Object.entries(keep).map(([k, v]) => v && <input key={k} type="hidden" name={k} value={v} />)}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {select("formation", "Formation", "Any formation", formations, current.formation)}
        {select("motion", "Motion", "Any motion", motions, current.motion)}
        {select("concept", "Concept", "Any concept", concepts, current.concept)}
        {select("type", "Type", "Any type", types, current.type)}
      </div>
      <div className="flex gap-2">
        <input className="input flex-1" name="q" defaultValue={current.q} placeholder="Or type part of a play name" />
        <button className="btn btn-outline">Find</button>
      </div>
      {any && (
        <Link href={`/t/${teamId}/install?${new URLSearchParams(Object.entries(keep).filter(([, v]) => v)).toString()}`} className="self-start text-sm text-muted underline">
          Clear filters
        </Link>
      )}
    </Form>
  );
}

const Caret = ({ open }: { open: boolean }) => (
  <svg width="14" height="14" viewBox="0 0 12 12" aria-hidden className={`shrink-0 transition-transform ${open ? "rotate-180" : ""}`}>
    <path d="M2 4l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.8" />
  </svg>
);

/**
 * A section that folds away behind its title (the caret). It remembers on
 * this device whether the coach left it open or shut.
 */
export function Fold({ id, title, aside, startOpen, children }: { id: string; title: string; aside?: React.ReactNode; startOpen: boolean; children: React.ReactNode }) {
  const [open, setOpen] = useState(startOpen);
  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(`fold:${id}`);
      // eslint-disable-next-line react-hooks/set-state-in-effect -- the saved choice is only known in the browser
      if (saved) setOpen(saved === "open");
    } catch {
      // no storage (private mode): the default stands
    }
  }, [id]);
  const flip = () => {
    const next = !open;
    setOpen(next);
    try {
      window.localStorage.setItem(`fold:${id}`, next ? "open" : "shut");
    } catch {
      // not remembered, still folds
    }
  };
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button className="flex items-center gap-2 text-left font-semibold" aria-expanded={open} onClick={flip}>
          <Caret open={open} />
          {title}
          <span className="text-sm font-normal text-muted">{open ? "Hide" : "Show"}</span>
        </button>
        <span className="flex flex-wrap items-center gap-3">{aside}</span>
      </div>
      {open && children}
    </div>
  );
}

export type PickRow = {
  id: string;
  name: string;
  tags: string;
  approved: boolean;
  picked: boolean;
  topicName: string | null;
  viaTopic: boolean;
  /** the drawing; null in the list view */
  data: PlayData | null;
};
export type PickSection = { key: string; label: string; ids: string[]; total: number; inInstall: number };

const TAG_CHOICES: Array<{ tag: keyof CallTagsPatch; label: string; clear: string; options: ReadonlyArray<{ value: string; label: string }> }> = [
  { tag: "yards", label: "Yards expected", clear: "No yards", options: YARDS },
  { tag: "field", label: "Boundary or field", clear: "Either side", options: FIELD_SIDES },
  { tag: "dir", label: "Direction", clear: "As Reps reads it", options: DIRECTIONS },
];

/**
 * The plays that fit, in the coach's groups: tick plays (or a whole group),
 * then add them to the install, take them out, or tag them.
 */
export function PickBoard({ teamId, rows, sections, grouped, list }: { teamId: string; rows: Record<string, PickRow>; sections: PickSection[]; grouped: boolean; list: boolean }) {
  const router = useRouter();
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [shut, setShut] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<{ text: string; bad?: boolean } | null>(null);
  const ticked = [...sel].map((id) => rows[id]).filter((r): r is PickRow => Boolean(r));
  const toAdd = ticked.filter((r) => !r.picked);
  const toRemove = ticked.filter((r) => r.picked);
  const allIds = [...new Set(sections.flatMap((s) => s.ids))];

  const install = async (ids: string[], on: boolean) => {
    setBusy(on ? "add" : "remove");
    setNote(null);
    const r = await safeCall(() => setPlaysInstallAction(teamId, ids, on), on ? "Adding" : "Removing");
    setBusy(null);
    if (!r.ok) return setNote({ text: r.error, bad: true });
    setSel(new Set());
    router.refresh();
  };
  const tag = async (choice: string) => {
    const [name, value] = choice.split(":") as [keyof CallTagsPatch, string];
    const group = TAG_CHOICES.find((t) => t.tag === name);
    if (!group || !ticked.length) return;
    setBusy("tag");
    setNote(null);
    const r = await safeCall(() => setCallTagsAction(teamId, ticked.map((x) => x.id), { [name]: value || null } as CallTagsPatch), "Tagging");
    setBusy(null);
    if (!r.ok) return setNote({ text: r.error, bad: true });
    setNote({ text: `Tagged ${r.n} play${r.n === 1 ? "" : "s"}: ${value ? group.options.find((o) => o.value === value)?.label : group.clear}.` });
    router.refresh();
  };
  const toggle = (id: string) =>
    setSel((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  const tickAll = (ids: string[]) =>
    setSel((s) => {
      const n = new Set(s);
      const every = ids.every((id) => n.has(id));
      for (const id of ids) {
        if (every) n.delete(id);
        else n.add(id);
      }
      return n;
    });
  const fold = (key: string) =>
    setShut((s) => {
      const n = new Set(s);
      if (n.has(key)) n.delete(key);
      else n.add(key);
      return n;
    });
  const keys = (id: string) => (e: React.KeyboardEvent) => {
    if (e.key === " " || e.key === "Enter") {
      e.preventDefault();
      toggle(id);
    }
  };
  const badges = (r: PickRow) => (
    <>
      {r.picked && <span className="rounded-full border border-brand px-2 py-0.5 text-xs font-semibold text-brand">In the install</span>}
      {!r.approved && <span className="text-xs text-warn">Not approved yet</span>}
      {r.viaTopic && !r.picked && <span className="text-xs text-muted">In through {r.topicName}</span>}
    </>
  );

  return (
    <div className="flex flex-col gap-4">
      {allIds.length > 1 && (
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <button className="underline" onClick={() => tickAll(allIds)}>
            {allIds.every((id) => sel.has(id)) ? "Untick all" : `Tick all ${allIds.length}`}
          </button>
          {grouped && sections.length > 1 && (
            <button className="underline" onClick={() => setShut(shut.size === sections.length ? new Set() : new Set(sections.map((s) => s.key)))}>
              {shut.size === sections.length ? "Open every group" : "Fold every group"}
            </button>
          )}
        </div>
      )}
      {sections.map((s) => {
        const open = !shut.has(s.key);
        const mine = s.ids.map((id) => rows[id]).filter((r): r is PickRow => Boolean(r));
        return (
          <section key={s.key} className="flex flex-col gap-2">
            {grouped && (
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-1">
                <button className="flex items-center gap-2 text-left" aria-expanded={open} onClick={() => fold(s.key)}>
                  <Caret open={open} />
                  <span className="font-display text-xl leading-none">{s.label}</span>
                  <span className="text-sm text-muted">
                    {s.total} play{s.total === 1 ? "" : "s"}
                    {s.inInstall > 0 && ` · ${s.inInstall} in the install`}
                  </span>
                </button>
                {open && mine.length > 0 && (
                  <button className="text-sm underline" onClick={() => tickAll(s.ids)}>
                    {s.ids.every((id) => sel.has(id)) ? "Untick these" : `Tick these ${s.ids.length}`}
                  </button>
                )}
              </div>
            )}
            {open &&
              (list ? (
                <ul className="flex flex-col">
                  {mine.map((r) => {
                    const on = sel.has(r.id);
                    return (
                      <li key={r.id}>
                        <div
                          role="checkbox"
                          aria-checked={on}
                          aria-label={r.name}
                          tabIndex={0}
                          onClick={() => toggle(r.id)}
                          onKeyDown={keys(r.id)}
                          className={`flex cursor-pointer items-center gap-3 border-b border-line px-1 py-2 ${on ? "bg-brand/10" : "hover:bg-card"}`}
                        >
                          <input type="checkbox" checked={on} readOnly tabIndex={-1} className="h-5 w-5 shrink-0" aria-hidden />
                          <div className="min-w-0 flex-1">
                            <div className="font-semibold">{r.name}</div>
                            <div className="text-xs text-muted">{r.tags}</div>
                          </div>
                          <div className="flex shrink-0 flex-col items-end gap-0.5">{badges(r)}</div>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {mine.map((r) => {
                    const on = sel.has(r.id);
                    return (
                      <li key={r.id}>
                        <div
                          role="checkbox"
                          aria-checked={on}
                          aria-label={r.name}
                          tabIndex={0}
                          onClick={() => toggle(r.id)}
                          onKeyDown={keys(r.id)}
                          className={`card flex h-full cursor-pointer flex-col gap-2 p-2 ${on ? "border-brand bg-brand/10" : r.picked ? "border-brand" : "hover:border-ink"}`}
                        >
                          {r.data && <PlaySvg data={r.data} fit compact className="pointer-events-none block w-full border border-line" />}
                          <div className="flex items-start gap-2 px-1">
                            <input type="checkbox" checked={on} readOnly tabIndex={-1} className="mt-0.5 h-5 w-5 shrink-0" aria-hidden />
                            <div className="flex min-w-0 flex-1 flex-col items-start gap-0.5">
                              <div className="font-semibold">{r.name}</div>
                              <div className="text-xs text-muted">{r.tags}</div>
                              {badges(r)}
                            </div>
                          </div>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              ))}
            {open && s.total > s.ids.length && <p className="text-sm text-muted">And {s.total - s.ids.length} more in this group: switch to the list to see them all.</p>}
          </section>
        );
      })}
      {(ticked.length > 0 || note) && (
        <div className="sticky bottom-3 z-10 flex flex-col gap-1">
          {note && <p className={`px-3 py-2 text-sm shadow-lg ${note.bad ? "bg-warn-bg text-bad" : "bg-ok-bg text-ok"}`}>{note.text}</p>}
          {ticked.length > 0 && (
            <div className="card flex flex-wrap items-center gap-2 p-2 shadow-lg">
              <span className="px-1 text-sm font-semibold">{ticked.length} ticked</span>
              {toAdd.length > 0 && (
                <button className="btn btn-primary min-h-11" disabled={!!busy} onClick={() => install(toAdd.map((r) => r.id), true)}>
                  {busy === "add" ? "Adding…" : `Add ${toAdd.length} to the install`}
                </button>
              )}
              {toRemove.length > 0 && (
                <button className="btn btn-outline min-h-11" disabled={!!busy} onClick={() => install(toRemove.map((r) => r.id), false)}>
                  {busy === "remove" ? "Removing…" : `Take ${toRemove.length} out`}
                </button>
              )}
              <select className="input min-h-11 w-auto" value="" disabled={!!busy} aria-label="Tag the ticked plays" onChange={(e) => e.target.value && tag(e.target.value)}>
                <option value="">{busy === "tag" ? "Tagging…" : "Tag them…"}</option>
                {TAG_CHOICES.map((t) => (
                  <optgroup key={t.tag} label={t.label}>
                    {t.options.map((o) => (
                      <option key={o.value} value={`${t.tag}:${o.value}`}>
                        {o.label}
                      </option>
                    ))}
                    <option value={`${t.tag}:`}>{t.clear}</option>
                  </optgroup>
                ))}
              </select>
              <button className="ml-auto px-2 text-sm text-muted underline" onClick={() => setSel(new Set())}>
                Untick
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/** Take one picked play out of the install (from the "In the install" list). */
export function RemovePlay({ teamId, id }: { teamId: string; id: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  return (
    <button
      className="text-sm text-muted underline"
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        await safeCall(() => setPlaysInstallAction(teamId, [id], false), "Removing");
        setBusy(false);
        router.refresh();
      }}
    >
      {busy ? "Removing…" : "Remove"}
    </button>
  );
}
