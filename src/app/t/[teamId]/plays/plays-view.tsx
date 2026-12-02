import { getAccess } from "@/shared/access/server";
import Link from "next/link";
import { FACET_LABEL, FACETS, facetOptions, filterFrom, filterQuery, filterSummary, fits, toggle, type Facet } from "@/domain/facets";
import { playbookPlays, playbookViews } from "@/server/playbook";
import { MenuButton } from "@/components/menu-button";
import { DeleteView, PlaybookGrid, SaveView, type GridRow } from "./plays-client";

const seg = (on: boolean) => `px-3.5 py-2 text-sm font-semibold ${on ? "bg-brand text-brand-ink" : "bg-card hover:text-brand"}`;
const chip = (on: boolean) => `inline-flex items-center gap-1 px-2.5 py-1 text-sm ${on ? "bg-brand text-brand-ink" : "border border-line bg-card hover:border-ink"}`;
const PAGE = 48;

/** Facets worth showing first; the rest sit behind "More filters". */
const MAIN: Facet[] = ["formation", "personnel", "motion", "concept", "pressure", "scheme", "type"];

/**
 * Every play, findable by anything it is: pick formations, personnel, motion,
 * concept, blocking scheme... in any combination, save the combination as a
 * view, and add what it finds to this week's install.
 */
export async function PlaysView({ teamId, sp, header }: { teamId: string; sp: Record<string, string | string[] | undefined>; header: React.ReactNode }) {
  const [rows, views, access] = await Promise.all([playbookPlays(teamId), playbookViews(teamId), getAccess(teamId)]);
  const canPrint = access.can("playbook.print");
  const filter = filterFrom(sp);
  const q = typeof sp.q === "string" ? sp.q.slice(0, 80) : "";
  const n = Math.min(Math.max(Number(sp.n) || PAGE, PAGE), 600);
  const options = facetOptions(rows, filter, q);
  const found = rows.filter((r) => fits(r.facets, r.name, filter, q));
  const query = filterQuery(filter, q);
  const labelOf = (f: Facet, v: string) => options[f].find((o) => o.value === v)?.label ?? v;
  const href = (next: string) => `/t/${teamId}/plays${next ? `?${next}` : ""}`;
  const any = Boolean(query);
  // a facet is worth offering when it splits the plays (or the coach already picked from it)
  const useful = (f: Facet) => options[f].length > 1 || (options[f][0] !== undefined && options[f][0].n < found.length) || (filter[f]?.length ?? 0) > 0;
  const shownFacets = FACETS.filter(useful);
  // offense or defense is picked at the top, not under More filters: drawn defensive calls were buried there
  const sides = options.side.length > 1 || (filter.side?.length ?? 0) > 0;
  const more = shownFacets.filter((f) => !MAIN.includes(f) && !(sides && f === "side"));
  // how many filter picks there are, the offense/defense switch aside
  const picked = FACETS.filter((f) => !(sides && f === "side")).reduce((n, f) => n + (filter[f]?.length ?? 0), 0);
  const grid: GridRow[] = found.slice(0, n).map((r) => ({
    id: r.id,
    name: r.name,
    tags: (["formation", "personnel", "motion", "concept", "scheme"] as Facet[])
      .flatMap((f) => (r.facets[f] ?? []).map((v) => v.label))
      .filter((x, i, a) => a.indexOf(x) === i)
      .join(" · "),
    approved: r.approved,
    inInstall: r.inInstall,
    data: r.data,
  }));
  const activeView = views.find((v) => v.query === query);

  const group = (f: Facet) => (
    <div key={f} className="flex flex-col gap-1">
      <span className="label">{FACET_LABEL[f]}</span>
      <div className="flex flex-wrap gap-1">
        {options[f].slice(0, 30).map((o) => (
          <Link key={o.value} href={href(filterQuery(toggle(filter, f, o.value), q))} className={chip(o.on)} aria-pressed={o.on} scroll={false}>
            {o.label}
            <span className={o.on ? "" : "text-muted"}>{o.n}</span>
          </Link>
        ))}
      </div>
    </div>
  );

  return (
    <div className="flex flex-col gap-4">
      {header}
      {/* one row: offense or defense, the search, and the filters behind one button */}
      <div className="flex flex-wrap items-center gap-2">
        {sides && (
          <div className="flex overflow-hidden rounded-lg border border-line" role="group" aria-label={FACET_LABEL.side}>
            <Link href={href(filterQuery({ ...filter, side: [] }, q))} className={seg(!filter.side?.length)} aria-pressed={!filter.side?.length} scroll={false}>
              All <span className="opacity-70">{rows.length}</span>
            </Link>
            {[...options.side]
              .sort((a, b) => (a.value === "offense" ? -1 : b.value === "offense" ? 1 : 0))
              .map((o) => (
                <Link key={o.value} href={href(filterQuery({ ...filter, side: o.on ? [] : [o.value] }, q))} className={seg(o.on)} aria-pressed={o.on} scroll={false}>
                  {o.label} <span className="opacity-70">{o.n}</span>
                </Link>
              ))}
          </div>
        )}
        <form className="flex min-w-60 flex-1 gap-2" action={`/t/${teamId}/plays`} role="search">
          {FACETS.flatMap((f) => (filter[f] ?? []).map((v) => <input key={`${f}:${v}`} type="hidden" name={f} value={v} />))}
          <input className="input h-10 flex-1" name="q" defaultValue={q} placeholder="Find a play: 26 Power, Smash, Trips…" aria-label="Find a play by name" />
          <button className="btn btn-outline h-10">Find</button>
        </form>
      </div>

      {shownFacets.some((f) => f !== "side" || !sides) && (
        <details className="card group p-0" open={picked > 0 || undefined}>
          <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 text-sm font-semibold">
            <span>
              Filters{picked > 0 ? ` · ${picked} picked` : ""}
              <span className="ml-2 font-normal text-muted">formation, personnel, motion, concept, status and more</span>
            </span>
            <svg width="14" height="14" viewBox="0 0 12 12" aria-hidden className="transition-transform group-open:rotate-180">
              <path d="M2 4l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.8" />
            </svg>
          </summary>
          <div className="flex flex-col gap-3 border-t border-line p-4">
            <p className="text-xs text-muted">Picks in the same row mean any of them; picks in different rows mean all of them.</p>
            {[...MAIN.filter((f) => shownFacets.includes(f)), ...more].map(group)}
          </div>
        </details>
      )}

      {views.length > 0 && (
        <div className="flex flex-wrap items-center gap-1" aria-label="Saved views">
          <span className="label mr-1">Views</span>
          <Link href={href("")} className={chip(!any)}>
            All plays
          </Link>
          {views.map((v) => (
            <span key={v.id} className={`${chip(activeView?.id === v.id)} pr-1`}>
              <Link href={href(v.query)}>{v.name}</Link>
              <DeleteView teamId={teamId} id={v.id} name={v.name} />
            </span>
          ))}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm" aria-live="polite">
        <span className="font-semibold">
          {found.length} play{found.length === 1 ? "" : "s"}
          {any ? "" : " in all"}
        </span>
        {any && <span className="text-muted">{[filterSummary(filter, labelOf), q ? `“${q}”` : ""].filter(Boolean).join(" · ")}</span>}
        {any && (
          <Link href={href("")} className="text-muted underline">
            Clear
          </Link>
        )}
        {any && !activeView && <SaveView teamId={teamId} query={query} />}
        {found.length > 0 && (
          <span className="ml-auto">
            <MenuButton
              label="Print"
              items={[
                {
                  href: `/t/${teamId}/plays/print${query ? `?${query}` : ""}`,
                  label: any ? `Print these ${found.length}` : "Print the playbook",
                  note: "Cards, call sheet and scout cards",
                  off: canPrint ? undefined : "Printing is turned off for your role. Ask your head coach.",
                },
                { href: `/t/${teamId}/plays/wristband${query ? `?${query}` : ""}`, label: "Wristband", note: "Band setups and numbered cards" },
              ]}
            />
          </span>
        )}
      </div>

      {found.length === 0 ? (
        <p className="card p-6 text-center text-muted">Nothing fits all of that. Take a pick off to see more.</p>
      ) : (
        <PlaybookGrid key={query} teamId={teamId} rows={grid} total={found.length} />
      )}
      {found.length > n && (
        <Link href={href([query, `n=${n + PAGE}`].filter(Boolean).join("&"))} className="btn btn-outline self-center" scroll={false}>
          Show more ({found.length - n} left)
        </Link>
      )}
    </div>
  );
}
