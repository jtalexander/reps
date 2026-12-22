import Link from "next/link";
import { and, asc, eq } from "drizzle-orm";
import { db } from "@/db";
import { topics } from "@/db/teach-schema";
import { FACET_LABEL, GROUP_BY, groupPlays, isGroupBy, type Facet, type GroupBy } from "@/domain/facets";
import { playbookPlays, type PlaybookPlay } from "@/server/playbook";
import { requireCoach } from "@/server/teams";
import { ClearInstall, InstallToggle } from "../teach/install-button";
import { Filters, Fold, InstallName, PickBoard, RemovePlay, type FilterOption, type PickRow, type PickSection } from "./install-client";

export const metadata = { title: "Install" };

/** Drawings shown at once with no grouping, and in each group; the list view shows every play. */
const SHOW = 60;
const PER_GROUP = 12;

const str = (v: unknown) => (typeof v === "string" ? v.slice(0, 80) : "");
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9#-]+/g, " ").trim();
const NONE = "none";

/** What the group of plays with no value is called, per way of grouping. */
const NO_GROUP: Record<GroupBy, string> = {
  formation: "Formation not read",
  type: "No play type yet",
  good_vs: "Not tagged good against anything",
  yards: "No yards tagged",
  field: "Boundary or field not tagged",
  direction: "No direction",
  concept: "No concept",
  personnel: "Personnel not read",
};
const GROUP_LABEL: Record<GroupBy, string> = { ...FACET_LABEL, concept: "Concept", good_vs: "Good against" };

const first = (p: PlaybookPlay, f: Facet) => p.facets[f]?.[0] ?? null;

/** Count a facet's values over the plays, for one filter's dropdown (A to Z). */
function options(ps: PlaybookPlay[], f: Facet, none?: string): FilterOption[] {
  const m = new Map<string, FilterOption>();
  for (const p of ps) {
    const v = first(p, f) ?? (none ? { value: NONE, label: none } : null);
    if (!v) continue;
    const o = m.get(v.value) ?? { value: v.value, label: v.label, n: 0 };
    o.n++;
    m.set(v.value, o);
  }
  return [...m.values()].sort((a, b) => Number(a.value === NONE) - Number(b.value === NONE) || a.label.localeCompare(b.label));
}

const tagLine = (p: PlaybookPlay) =>
  (["formation", "motion", "concept", "type", "yards", "field"] as Facet[])
    .flatMap((f) => (p.facets[f] ?? []).map((v) => v.label))
    .filter((x, i, a) => a.indexOf(x) === i)
    .join(" · ") || "Reps couldn't tell its formation or concept";

const chip = (on: boolean) => `shrink-0 px-2.5 py-1 text-sm ${on ? "bg-brand font-semibold text-brand-ink" : "border border-line bg-card hover:border-ink"}`;

/**
 * This week's install: name it, see what's in it (folded away when it gets
 * long), and pick plays found by formation, motion, concept and type, laid out
 * in groups the way the coach thinks: by formation, play type, what a play is
 * good against, yards expected, boundary or field, direction.
 */
export default async function Install({ params, searchParams }: PageProps<"/t/[teamId]/install">) {
  const { teamId } = await params;
  const sp = await searchParams;
  const { team } = await requireCoach(teamId);
  const all = await playbookPlays(teamId);
  const wholeTopics = await db
    .select({ id: topics.id, name: topics.name })
    .from(topics)
    .where(and(eq(topics.teamId, teamId), eq(topics.inInstall, true), eq(topics.archived, false)))
    .orderBy(asc(topics.sort));

  const f = { formation: str(sp.formation), motion: str(sp.motion), concept: str(sp.concept), type: str(sp.type), q: str(sp.q) };
  const by: GroupBy | null = isGroupBy(sp.by) ? sp.by : null;
  const list = sp.view === "list";
  const is = (p: PlaybookPlay, facet: Facet, want: string) => !want || (want === NONE ? !first(p, facet) : first(p, facet)?.value === want);
  const fits = (p: PlaybookPlay) =>
    is(p, "formation", f.formation) &&
    is(p, "motion", f.motion) &&
    is(p, "concept", f.concept) &&
    is(p, "type", f.type) &&
    (!f.q || norm(f.q).split(" ").every((w) => norm(`${p.name} ${tagLine(p)} ${p.topicName ?? ""}`).includes(w)));
  const shown = all.filter(fits);
  const inInstall = all.filter((p) => p.inInstall);
  const picked = all.filter((p) => p.picked);
  const total = inInstall.length;

  // the page's address with one thing changed (the filters stay)
  const href = (change: Record<string, string | null>) => {
    const u = new URLSearchParams();
    const cur: Record<string, string> = { ...f, by: by ?? "", view: list ? "list" : "" };
    for (const [k, v] of Object.entries({ ...cur, ...change })) if (v) u.set(k, v);
    const q = u.toString();
    return `/t/${teamId}/install${q ? `?${q}` : ""}`;
  };

  // the plays to pick from, laid out: one group, or a group per value
  const groups = by ? groupPlays(shown, by, NO_GROUP[by]) : [{ value: "all", label: "", rows: shown }];
  const cap = list ? Infinity : by ? PER_GROUP : SHOW;
  const rows: Record<string, PickRow> = {};
  const sections: PickSection[] = groups.map((g) => {
    const show = g.rows.slice(0, cap);
    for (const p of show)
      rows[p.id] ??= {
        id: p.id,
        name: p.name,
        tags: tagLine(p),
        approved: p.approved,
        picked: p.picked,
        topicName: p.topicName,
        viaTopic: p.viaTopic,
        data: list ? null : p.data,
      };
    return { key: g.value || "none", label: g.label, ids: show.map((p) => p.id), total: g.rows.length, inInstall: g.rows.filter((p) => p.inInstall).length };
  });
  const hidden = sections.some((s) => s.total > s.ids.length);

  // what's in the install, in the same groups
  const pickedGroups = by ? groupPlays(picked, by, NO_GROUP[by]) : [{ value: "all", label: "", rows: picked }];

  return (
    <div className="flex flex-col gap-4">
      <div>
        <h1 className="text-4xl">{team.installName || "This week's install"}</h1>
        <p className="text-sm text-muted">
          Pick the plays you&apos;re putting in this week. Your players get them first in their play quizzes, Draw my job and play cards, with the lessons from their topics.
        </p>
      </div>

      <section className="card flex flex-col gap-3 p-4">
        <InstallName teamId={teamId} name={team.installName} />
        <div className="border-t border-line pt-3">
          <Fold
            id={`install-in:${teamId}`}
            // a long install folds itself away so picking more plays isn't a scroll
            startOpen={picked.length + wholeTopics.length <= 6}
            title={`In the install · ${total} play${total === 1 ? "" : "s"}${wholeTopics.length ? ` · ${wholeTopics.length} whole topic${wholeTopics.length === 1 ? "" : "s"}` : ""}`}
            aside={
              <>
                {total > 0 && (
                  <Link href={`/t/${teamId}/plays/wristband?install=in`} className="text-sm font-semibold underline">
                    Wristband
                  </Link>
                )}
                {(total > 0 || wholeTopics.length > 0 || team.installName) && <ClearInstall teamId={teamId} count={picked.length + wholeTopics.length} />}
              </>
            }
          >
            {total === 0 && wholeTopics.length === 0 ? (
              <p className="text-sm text-muted">Nothing yet. Find plays below, tick them, and tap Add.</p>
            ) : (
              <div className="flex flex-col gap-3">
                {wholeTopics.length > 0 && (
                  <div className="flex flex-wrap items-center gap-2">
                    {wholeTopics.map((t) => (
                      <span key={t.id} className="flex items-center gap-2 border border-line px-2 py-1 text-sm">
                        <Link href={`/t/${teamId}/teach/topic/${t.id}`} className="underline">
                          {t.name}
                        </Link>
                        <InstallToggle teamId={teamId} topicId={t.id} on />
                      </span>
                    ))}
                  </div>
                )}
                {pickedGroups.map((g) => (
                  <div key={g.value || "none"}>
                    {by && (
                      <div className="label pt-1">
                        {g.label} · {g.rows.length}
                      </div>
                    )}
                    <ul className="flex flex-col text-sm">
                      {g.rows.map((p) => (
                        <li key={p.id} className="flex items-center justify-between gap-2 border-t border-line py-1.5">
                          <span className="min-w-0">
                            <Link href={`/t/${teamId}/plays/${p.id}`} className="font-semibold underline">
                              {p.name}
                            </Link>
                            <span className="block text-xs text-muted">
                              {tagLine(p)}
                              {!p.approved && <span className="text-warn"> · not approved yet</span>}
                            </span>
                          </span>
                          <RemovePlay teamId={teamId} id={p.id} />
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
            )}
          </Fold>
        </div>
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="font-semibold">Pick plays</h2>
        {all.length === 0 ? (
          <p className="card p-4 text-sm text-muted">
            No real plays yet. Convert your playbook&apos;s drawings on{" "}
            <Link className="underline" href={`/t/${teamId}/plays/converted`}>
              Real plays
            </Link>{" "}
            or{" "}
            <Link className="underline" href={`/t/${teamId}/plays/build`}>
              draw a play
            </Link>
            , then pick them here.
          </p>
        ) : (
          <>
            <Filters
              teamId={teamId}
              current={f}
              keep={{ by: by ?? "", view: list ? "list" : "" }}
              formations={options(all, "formation")}
              motions={options(all, "motion", "No motion")}
              concepts={options(all, "concept")}
              types={options(all, "type")}
            />
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
              <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Group the plays by">
                <span className="label mr-1">Group by</span>
                <Link href={href({ by: null })} className={chip(!by)} aria-pressed={!by} scroll={false}>
                  No groups
                </Link>
                {GROUP_BY.map((g) => (
                  <Link key={g} href={href({ by: g })} className={chip(by === g)} aria-pressed={by === g} scroll={false}>
                    {GROUP_LABEL[g]}
                  </Link>
                ))}
              </div>
              <div className="ml-auto flex overflow-hidden rounded-lg border border-line" role="group" aria-label="Show plays as">
                <Link href={href({ view: null })} className={`px-3 py-1 text-sm ${!list ? "bg-brand font-semibold text-brand-ink" : "bg-card"}`} aria-pressed={!list} scroll={false}>
                  Drawings
                </Link>
                <Link href={href({ view: "list" })} className={`px-3 py-1 text-sm ${list ? "bg-brand font-semibold text-brand-ink" : "bg-card"}`} aria-pressed={list} scroll={false}>
                  List
                </Link>
              </div>
            </div>
            <p className="text-sm text-muted">
              {shown.length === 0
                ? "No plays fit those filters."
                : `${shown.length} play${shown.length === 1 ? "" : "s"}${by ? ` in ${sections.length} group${sections.length === 1 ? "" : "s"}` : ""}. Tap plays to tick them, then add them or tag them.`}
              {hidden && (
                <>
                  {" "}
                  Not every drawing is shown:{" "}
                  <Link href={href({ view: "list" })} className="underline" scroll={false}>
                    see them all as a list
                  </Link>{" "}
                  or narrow it with the filters.
                </>
              )}
            </p>
            <PickBoard key={JSON.stringify({ f, by, list })} teamId={teamId} rows={rows} sections={sections} grouped={Boolean(by)} list={list} />
          </>
        )}
      </section>
    </div>
  );
}
