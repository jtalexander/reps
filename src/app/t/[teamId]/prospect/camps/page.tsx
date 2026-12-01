import { requireProduct } from "@/shared/access/server";
import { listCamps, type Camp } from "@/prospect/server/extras";
import { CampDates } from "@/prospect/ui/camps";
import { addCampAction, removeCampAction, updateCampAction } from "../actions";

export const metadata = { title: "Camps" };

function Fields({ camp }: { camp?: Camp }) {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <label className="flex flex-col gap-1 sm:col-span-2">
        <span className="label">Camp</span>
        <input name="name" defaultValue={camp?.name} maxLength={100} className="input" placeholder="Elite Prospect Camp" required />
      </label>
      <label className="flex flex-col gap-1">
        <span className="label">Hosted by</span>
        <input name="host" defaultValue={camp?.host} maxLength={100} className="input" placeholder="State University" />
      </label>
      <label className="flex flex-col gap-1">
        <span className="label">Where</span>
        <input name="location" defaultValue={camp?.location} maxLength={120} className="input" placeholder="Boulder, CO" />
      </label>
      <label className="flex flex-col gap-1">
        <span className="label">Starts</span>
        <input type="date" name="startsOn" defaultValue={camp?.startsOn} className="input" required />
      </label>
      <label className="flex flex-col gap-1">
        <span className="label">Ends (if more than a day)</span>
        <input type="date" name="endsOn" defaultValue={camp?.endsOn ?? ""} className="input" />
      </label>
      <label className="flex flex-col gap-1 sm:col-span-2">
        <span className="label">Registration link</span>
        <input name="registrationUrl" defaultValue={camp?.registrationUrl} maxLength={500} className="input" placeholder="https://" inputMode="url" />
      </label>
      <label className="flex flex-col gap-1 sm:col-span-2">
        <span className="label">Notes for players</span>
        <textarea name="notes" defaultValue={camp?.notes} rows={2} maxLength={600} className="input py-2" placeholder="Cost, who should go, what to bring" />
      </label>
    </div>
  );
}

/** The camp list staff keep for players planning their offseason. */
export default async function Camps({ params, searchParams }: PageProps<"/t/[teamId]/prospect/camps">) {
  const { teamId } = await params;
  const { e } = await searchParams;
  const access = await requireProduct(teamId, "prospect");
  const camps = await listCamps(teamId);
  const mayEdit = access.can("prospect.edit");
  const today = new Date().toISOString().slice(0, 10);
  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-4xl">Camps</h1>
        <p className="mt-1 max-w-prose text-sm text-muted">Players see the upcoming camps on their phone, with dates, where it is and a link to register.</p>
      </div>
      {typeof e === "string" && e && <p className="rounded-lg bg-bad-bg px-3 py-2 text-sm text-bad">{e}</p>}
      {mayEdit && (
        <form action={addCampAction.bind(null, teamId)} className="card flex flex-col gap-3 p-4">
          <h2 className="text-2xl">Add a camp</h2>
          <Fields />
          <button className="btn btn-primary self-start">Add camp</button>
        </form>
      )}
      {camps.length === 0 ? (
        <p className="card p-4 text-sm text-muted">No camps on the list yet.</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {camps.map((c) => (
            <li key={c.id} className={`card flex flex-col gap-2 p-4 ${(c.endsOn ?? c.startsOn) < today ? "opacity-60" : ""}`}>
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h3 className="text-lg">{c.name}</h3>
                <span className="text-sm text-muted">
                  <CampDates camp={c} />
                  {(c.endsOn ?? c.startsOn) < today ? " · over" : ""}
                </span>
              </div>
              <p className="text-sm text-muted">{[c.host, c.location].filter(Boolean).join(" · ")}</p>
              {mayEdit && (
                <details className="text-sm">
                  <summary className="cursor-pointer text-muted underline">Change or remove</summary>
                  <form action={updateCampAction.bind(null, teamId, c.id)} className="mt-3 flex flex-col gap-3">
                    <Fields camp={c} />
                    <div className="flex flex-wrap gap-3">
                      <button className="btn btn-ghost">Save</button>
                      <button formAction={removeCampAction.bind(null, teamId, c.id)} formNoValidate className="btn text-bad underline">
                        Remove
                      </button>
                    </div>
                  </form>
                </details>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
