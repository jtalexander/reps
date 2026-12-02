const day = (d: string, year = false) => new Date(`${d}T12:00:00`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", ...(year ? { year: "numeric" } : {}) });

interface CampLite {
  id: string;
  name: string;
  host: string;
  startsOn: string;
  endsOn: string | null;
  location: string;
  registrationUrl: string;
  notes: string;
}

export function CampDates({ camp }: { camp: Pick<CampLite, "startsOn" | "endsOn"> }) {
  return <>{camp.endsOn && camp.endsOn !== camp.startsOn ? `${day(camp.startsOn)} to ${day(camp.endsOn, true)}` : day(camp.startsOn, true)}</>;
}

/** Upcoming camps as a player reads them on a phone. */
export function CampList({ camps, empty }: { camps: CampLite[]; empty: string }) {
  if (camps.length === 0) return <p className="card p-4 text-sm text-muted">{empty}</p>;
  return (
    <ul className="flex flex-col gap-2">
      {camps.map((c) => (
        <li key={c.id} className="card flex flex-col gap-2 p-4">
          <div>
            <h3 className="text-lg">{c.name}</h3>
            <p className="text-sm font-semibold">
              <CampDates camp={c} />
            </p>
            <p className="text-sm text-muted">{[c.host, c.location].filter(Boolean).join(" · ")}</p>
          </div>
          {c.notes && <p className="text-sm whitespace-pre-line">{c.notes}</p>}
          {c.registrationUrl && (
            <a href={c.registrationUrl} target="_blank" rel="noopener noreferrer" className="btn btn-ghost min-h-11 self-start">
              Register
            </a>
          )}
        </li>
      ))}
    </ul>
  );
}
