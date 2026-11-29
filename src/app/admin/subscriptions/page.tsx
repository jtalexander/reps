import Link from "next/link";
import { adminTeams, requireAdmin } from "@/server/admin";
import { DEFAULT_STATUS, PRODUCT_LABEL, productOn, type Entitlement } from "@/shared/access/permissions";
import { allEntitlements } from "@/shared/access/server";
import { setTeamProductAction } from "../actions";

export const metadata = { title: "Subscriptions" };

const PRODUCTS = ["install", "breakdown", "prospect"] as const;
const SOON = 30;
const day = (d: string | Date | null) => (d ? new Date(typeof d === "string" ? `${d}T12:00:00` : d).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : "");
const FILTERS = [
  ["all", "All"],
  ["ending", "Ending soon"],
  ["trial", "On trial"],
  ["ended", "Ended or off"],
  ["bundle", "Bundle"],
  ["module", "Single module"],
] as const;

/** Today, and the day the "ending soon" window closes. */
function window30() {
  const now = new Date();
  const later = new Date(now);
  later.setDate(later.getDate() + SOON);
  return { today: now.toISOString().slice(0, 10), soon: later.toISOString().slice(0, 10) };
}

/** What every school has bought: one place for RepWon to turn products on, set trials and end dates, and see what is about to lapse. */
export default async function Subscriptions({ searchParams }: PageProps<"/admin/subscriptions">) {
  await requireAdmin();
  const { show, q } = await searchParams;
  const filter = FILTERS.some(([k]) => k === show) ? (show as string) : "all";
  const search = typeof q === "string" ? q.trim().toLowerCase() : "";
  const [teams, rows] = await Promise.all([adminTeams(), allEntitlements()]);
  const { today, soon } = window30();

  const view = teams.map((t) => {
    const mine = rows.filter((r) => r.teamId === t.id);
    const ents: Entitlement[] = mine.map((r) => ({ product: r.product, status: r.status, plan: r.plan, endsOn: r.endsOn }));
    const products = PRODUCTS.map((p) => {
      const row = mine.find((r) => r.product === p);
      const on = productOn(ents, p, today);
      const ending = on && !!row?.endsOn && row.endsOn <= soon;
      const lapsed = !!row?.endsOn && row.endsOn < today && row.status !== "off";
      return { product: p, row, on, ending, lapsed, trial: on && row?.status === "trial" };
    });
    return { team: t, products };
  });

  const count = (pick: (p: (typeof view)[number]["products"][number]) => boolean) => view.reduce((n, v) => n + v.products.filter(pick).length, 0);
  const shown = view.filter((v) => {
    if (search && !`${v.team.name} ${v.team.ownerName ?? ""} ${v.team.ownerEmail ?? ""}`.toLowerCase().includes(search)) return false;
    if (filter === "ending") return v.products.some((p) => p.ending);
    if (filter === "trial") return v.products.some((p) => p.trial);
    if (filter === "ended") return v.products.some((p) => !p.on);
    if (filter === "bundle" || filter === "module") return v.products.some((p) => p.on && p.row?.plan === filter);
    return true;
  });

  return (
    <main className="mx-auto flex w-full max-w-4xl flex-1 flex-col gap-6 px-4 py-8">
      <div>
        <p className="flex gap-4 text-sm text-muted">
          <Link href="/admin" className="underline">
            Admin
          </Link>
          <Link href="/coach" className="underline">
            Your teams
          </Link>
        </p>
        <h1 className="text-4xl">Subscriptions</h1>
        <p className="max-w-prose text-sm text-muted">
          Install, Breakdown and Prospect are sold together or one at a time. A team with nothing recorded has Install and nothing else. Past its end date a product turns itself off. Every change here is written to that team&rsquo;s log.
        </p>
      </div>

      <section className="grid grid-cols-2 gap-2 sm:grid-cols-6">
        {(
          [
            ["Teams", String(teams.length)],
            ["Install on", String(count((p) => p.product === "install" && p.on))],
            ["Breakdown on", String(count((p) => p.product === "breakdown" && p.on))],
            ["Prospect on", String(count((p) => p.product === "prospect" && p.on))],
            ["On trial", String(count((p) => p.trial))],
            [`Ending in ${SOON} days`, String(count((p) => p.ending))],
          ] as const
        ).map(([label, value]) => (
          <div key={label} className="card p-3">
            <p className="text-xs text-muted">{label}</p>
            <p className="text-2xl font-bold">{value}</p>
          </div>
        ))}
      </section>

      <section className="card flex flex-col gap-2 p-4 text-sm">
        <h2 className="font-semibold">Editions</h2>
        <p className="text-muted">
          <b className="text-ink">High school</b> is what is sold today. <b className="text-ink">RepWon Youth</b>{" "}
          <span className="rounded bg-card-2 px-1.5 py-0.5 text-xs">Coming soon</span> will be its own edition for youth leagues; it can&rsquo;t be sold or switched on yet.
        </p>
      </section>

      <form className="flex flex-wrap items-end gap-3 text-sm">
        <label className="flex flex-col gap-1">
          <span className="text-muted">Find a team, coach or email</span>
          <input name="q" defaultValue={search} className="input w-64 py-2" />
        </label>
        <input type="hidden" name="show" value={filter} />
        <button className="btn btn-outline min-h-9 px-3 text-sm">Search</button>
        <nav aria-label="Show" className="flex flex-wrap gap-1">
          {FILTERS.map(([k, label]) => (
            <Link key={k} href={`/admin/subscriptions?show=${k}${search ? `&q=${encodeURIComponent(search)}` : ""}`} aria-current={k === filter ? "true" : undefined} className={`rounded border px-2 py-1 ${k === filter ? "border-brand text-brand" : "border-line text-muted"}`}>
              {label}
            </Link>
          ))}
        </nav>
      </form>

      <ul className="flex flex-col gap-2">
        {shown.length === 0 && <li className="card p-4 text-sm text-muted">No teams match.</li>}
        {shown.map(({ team: t, products }) => (
          <li key={t.id} className="card flex flex-col gap-3 p-4">
            <div>
              <p className="font-semibold">
                <Link href={`/t/${t.id}`} className="underline" title="Open this team">
                  {t.name}
                </Link>
              </p>
              <p className="text-sm text-muted">
                {t.ownerName ?? "No head coach"} {t.ownerEmail && <span>· {t.ownerEmail}</span>} · {t.coaches} coach{t.coaches === 1 ? "" : "es"} · {t.players} player{t.players === 1 ? "" : "s"}
              </p>
            </div>
            {products.map(({ product, row, on, ending, lapsed, trial }) => (
              <form key={product} action={setTeamProductAction.bind(null, t.id, product)} className="flex flex-wrap items-end gap-2 border-t border-line pt-3 text-sm">
                <span className="flex w-28 flex-col">
                  <span className="font-semibold">{PRODUCT_LABEL[product]}</span>
                  <span className={`text-xs ${lapsed ? "text-bad" : ending ? "text-warn" : on ? "text-ok" : "text-muted"}`}>{lapsed ? "Ended" : ending ? "Ending soon" : trial ? "On trial" : on ? "On" : "Off"}</span>
                </span>
                <label className="flex flex-col gap-1">
                  <span className="text-xs text-muted">Access</span>
                  <select name="status" defaultValue={row?.status ?? DEFAULT_STATUS[product]} className="input w-auto py-2">
                    <option value="active">On</option>
                    <option value="trial">Trial</option>
                    <option value="off">Off</option>
                  </select>
                </label>
                <label className="flex flex-col gap-1">
                  <span className="text-xs text-muted">Sold as</span>
                  <select name="plan" defaultValue={row?.plan ?? ""} className="input w-auto py-2">
                    <option value="">Not set</option>
                    <option value="bundle">Bundle</option>
                    <option value="module">Single module</option>
                    <option value="pilot">Pilot</option>
                  </select>
                </label>
                <label className="flex flex-col gap-1">
                  <span className="text-xs text-muted">Ends (last day)</span>
                  <input name="endsOn" type="date" defaultValue={row?.endsOn ?? ""} className="input w-auto py-2" />
                </label>
                <label className="flex min-w-40 flex-1 flex-col gap-1">
                  <span className="text-xs text-muted">Note</span>
                  <input name="note" defaultValue={row?.note ?? ""} maxLength={300} className="input py-2" />
                </label>
                <button className="btn btn-outline min-h-9 px-3 text-sm">Save</button>
                <span className="w-full text-xs text-muted">{row ? `Started ${day(row.startsOn) || "not recorded"} · last changed ${day(row.updatedAt)}${row.by ? ` by ${row.by}` : ""}` : "Nothing recorded: using the default."}</span>
              </form>
            ))}
          </li>
        ))}
      </ul>
    </main>
  );
}
