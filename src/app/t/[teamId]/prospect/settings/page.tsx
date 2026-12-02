import Link from "next/link";
import { appBaseUrl } from "@/lib/auth";
import { requireProduct } from "@/shared/access/server";
import { CATEGORIES, CATEGORY_LABEL } from "@/prospect/metrics";
import { getSettings, listMetrics } from "@/prospect/server/profiles";
import { addMetricAction, archiveMetricAction, saveSettingsAction } from "../actions";

export const metadata = { title: "Public page" };

/** The team's public players page (address, school colors, on or off) and what the team measures. */
export default async function ProspectSettings({ params, searchParams }: PageProps<"/t/[teamId]/prospect/settings">) {
  const { teamId } = await params;
  const { e, ok } = await searchParams;
  const access = await requireProduct(teamId, "prospect");
  const [settings, metrics] = await Promise.all([getSettings(teamId), listMetrics(teamId, { archived: true })]);
  const mayPublish = access.can("prospect.publish");
  const mayEdit = access.can("prospect.edit");
  const url = `${appBaseUrl()}/p/${settings.slug}`;
  return (
    <div className="flex flex-col gap-8">
      <div>
        <h1 className="text-4xl">Public page</h1>
        <p className="mt-1 max-w-prose text-sm text-muted">One page lists your published players, in your school&rsquo;s colors. Link to it from your program&rsquo;s website or embed it there.</p>
      </div>
      {typeof e === "string" && e && <p className="rounded-lg bg-bad-bg px-3 py-2 text-sm text-bad">{e}</p>}
      {typeof ok === "string" && ok && <p className="rounded-lg bg-ok-bg px-3 py-2 text-sm text-ok">{ok}</p>}

      <form action={saveSettingsAction.bind(null, teamId)} className="card flex flex-col gap-4 p-4">
        <fieldset disabled={!mayPublish} className="flex flex-col gap-4">
          <label className="flex flex-col gap-1">
            <span className="label">Program name, as recruiters should read it</span>
            <input name="schoolName" defaultValue={settings.schoolName} maxLength={80} className="input" required />
          </label>
          <label className="flex flex-col gap-1">
            <span className="label">Page address</span>
            <span className="flex items-center gap-2">
              <span className="shrink-0 text-sm text-muted">/p/</span>
              <input name="slug" defaultValue={settings.slug} maxLength={48} pattern="[a-zA-Z0-9\-]{3,48}" className="input font-mono" required />
            </span>
          </label>
          <div className="flex flex-wrap gap-4">
            <label className="flex flex-col gap-1">
              <span className="label">Main school color</span>
              <input type="color" name="colorPrimary" defaultValue={settings.colorPrimary} className="h-11 w-24 border border-line bg-card" />
            </label>
            <label className="flex flex-col gap-1">
              <span className="label">Second school color</span>
              <input type="color" name="colorSecondary" defaultValue={settings.colorSecondary} className="h-11 w-24 border border-line bg-card" />
            </label>
          </div>
          <label className="flex items-start gap-3">
            <input type="checkbox" name="publicOn" defaultChecked={settings.publicOn} className="mt-1 size-5" />
            <span>
              <b>Turn the public players page on</b>
              <span className="block text-sm text-muted">Only players who are published, with a parent or guardian&rsquo;s consent on file, appear. Turning this off hides every profile at once.</span>
            </span>
          </label>
          <button className="btn btn-primary self-start">Save</button>
        </fieldset>
        {!mayPublish && <p className="text-sm text-muted">Your role can&rsquo;t change the public page. Ask your head coach.</p>}
      </form>

      {settings.publicOn && (
        <section className="card flex flex-col gap-3 p-4 text-sm">
          <h2 className="text-2xl">Share it</h2>
          <p>
            Link:{" "}
            <Link href={`/p/${settings.slug}`} target="_blank" className="font-mono break-all underline">
              {url}
            </Link>
          </p>
          <div>
            <p className="text-muted">To embed it on your program&rsquo;s website, paste this where the page should appear:</p>
            <pre className="mt-1 overflow-x-auto border border-line bg-card-2 p-3 font-mono text-xs select-all">{`<iframe src="${url}" title="${settings.schoolName} players" style="width:100%;height:900px;border:0" loading="lazy"></iframe>`}</pre>
          </div>
          <p className="text-muted">Player pages ask search engines not to list them. They are found through your link, not by searching a player&rsquo;s name.</p>
        </section>
      )}

      <section id="measurables" className="flex flex-col gap-3">
        <div>
          <h2 className="text-2xl">What you measure</h2>
          <p className="text-sm text-muted">These are the numbers players, staff and trainers can log, and the ones you can put on a profile. Retiring one keeps its history.</p>
        </div>
        {CATEGORIES.map((c) => (
          <div key={c} className="card p-4">
            <h3 className="mb-2 text-lg">{CATEGORY_LABEL[c]}</h3>
            <ul className="flex flex-col text-sm">
              {metrics
                .filter((m) => m.category === c)
                .map((m) => (
                  <li key={m.id} className={`flex flex-wrap items-center justify-between gap-2 border-t border-line py-2 ${m.archived ? "opacity-60" : ""}`}>
                    <span>
                      <b>{m.label}</b> <span className="text-muted">{[m.unit, m.better === "lower" ? "lower is better" : "higher is better", m.archived ? "retired" : ""].filter(Boolean).join(" · ")}</span>
                    </span>
                    {mayEdit && (
                      <form action={archiveMetricAction.bind(null, teamId, m.id, !m.archived)}>
                        <button className="text-muted underline">{m.archived ? "Bring back" : "Retire"}</button>
                      </form>
                    )}
                  </li>
                ))}
            </ul>
          </div>
        ))}
        {mayEdit && (
          <form action={addMetricAction.bind(null, teamId)} className="card flex flex-wrap items-end gap-3 p-4">
            <label className="flex min-w-40 flex-1 flex-col gap-1">
              <span className="label">Add a measurable</span>
              <input name="label" maxLength={40} className="input" placeholder="Hang clean" required />
            </label>
            <label className="flex w-24 flex-col gap-1">
              <span className="label">Unit</span>
              <input name="unit" maxLength={12} className="input" placeholder="lb" />
            </label>
            <label className="flex flex-col gap-1">
              <span className="label">Part of</span>
              <select name="category" className="input">
                {CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {CATEGORY_LABEL[c]}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1">
              <span className="label">Better is</span>
              <select name="better" className="input">
                <option value="higher">Higher</option>
                <option value="lower">Lower</option>
              </select>
            </label>
            <button className="btn btn-ghost">Add</button>
          </form>
        )}
      </section>
    </div>
  );
}
