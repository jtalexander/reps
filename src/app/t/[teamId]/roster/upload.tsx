"use client";
import { useMemo, useState, useTransition } from "react";
import { alreadyOnRoster, gradeLabel, gradeOf, LINES_MAX, parseRosterCsv } from "@/shared/roster/rules";
import { uploadRosterAction } from "../actions";

const CSV_HOW = "From Google Sheets: File, Download, Comma-separated values (.csv). From Excel or Numbers: Save As (or Export) as CSV.";

/** Upload a roster spreadsheet saved as CSV: see who will be added, then add them. */
export function RosterUpload({ teamId, roster }: { teamId: string; roster: Array<{ name: string; jersey: string | null }> }) {
  const [file, setFile] = useState<{ name: string; text: string } | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const today = useMemo(() => new Date(), []);
  const read = useMemo(() => (file ? parseRosterCsv(file.text, today) : null), [file, today]);
  const fresh = read ? read.players.filter((p) => !alreadyOnRoster(p, roster)) : [];
  const repeats = read ? read.players.length - fresh.length : 0;

  async function pick(f: File | undefined) {
    setDone(null);
    if (!f) return setFile(null);
    if (f.size > 500_000) return setDone("That file is too big for a roster.");
    if (/\.(xlsx?|numbers|ods)$/i.test(f.name)) return setDone(CSV_HOW);
    setFile({ name: f.name, text: await f.text() });
  }

  function add() {
    if (!file) return;
    start(async () => {
      const r = await uploadRosterAction(teamId, file.text);
      setDone(r.error ?? `Added ${r.added} ${r.added === 1 ? "player" : "players"}${r.alreadyOn ? `; ${r.alreadyOn} already on the roster` : ""}.`);
      if (!r.error) setFile(null);
    });
  }

  return (
    <div className="card flex flex-col gap-3 p-4">
      <label className="label" htmlFor="roster-file">
        Or upload a roster spreadsheet (CSV)
      </label>
      <p className="text-sm text-muted">
        Headings in the first row: Name (or First and Last), Number, Position, Grade (or Class of), Parent Email. Only the first name and last initial are kept; any other column, such as the player&apos;s own email, phone or birthday, is ignored and never saved. {CSV_HOW}
      </p>
      <input id="roster-file" type="file" accept=".csv,text/csv,.txt,.xls,.xlsx" className="text-sm" onChange={(e) => void pick(e.target.files?.[0])} />
      {read?.error && (
        <p role="alert" className="text-sm text-bad">
          {read.error}
        </p>
      )}
      {read && !read.error && (
        <>
          <ul className="flex flex-col gap-0.5 text-sm text-muted">
            <li>
              {fresh.length} to add{repeats ? `, ${repeats} already on the roster (skipped)` : ""}
              {read.skipped ? `, ${read.skipped} rows without a name (skipped)` : ""}.
            </li>
            {read.cut > 0 && (
              <li className="text-bad">
                Only the first {LINES_MAX} players are read; {read.cut} more were left out. Upload them in a second file.
              </li>
            )}
            {read.trimmed > 0 && <li>{read.trimmed} full last names cut to an initial.</li>}
            <li>{read.players.filter((p) => p.guardianEmail).length} with a parent email (only a column headed Parent or Guardian email is read; a plain Email column could be the player&apos;s own and is skipped).</li>
            {read.ignored.length > 0 && <li>Not read or saved: {read.ignored.join(", ")}.</li>}
          </ul>
          {fresh.length > 0 && (
            <div className="max-h-72 overflow-auto rounded border border-line">
              <table className="w-full text-sm">
                <thead className="text-left text-muted">
                  <tr>
                    <th className="px-2 py-1 font-normal">Name</th>
                    <th className="px-2 py-1 font-normal">#</th>
                    <th className="px-2 py-1 font-normal">Positions</th>
                    <th className="px-2 py-1 font-normal">Grade</th>
                    <th className="px-2 py-1 font-normal">Parent email</th>
                  </tr>
                </thead>
                <tbody>
                  {fresh.map((p, i) => (
                    <tr key={i} className="border-t border-line">
                      <td className="px-2 py-1">{p.name}</td>
                      <td className="px-2 py-1 tabular-nums">{p.jersey ?? <span className="text-bad">none</span>}</td>
                      <td className="px-2 py-1">{p.positions.join(" ")}</td>
                      <td className="px-2 py-1">{gradeLabel(gradeOf(p.classYear, today))}</td>
                      <td className="px-2 py-1">{p.guardianEmail ?? <span className="text-bad">none</span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <button type="button" className="btn btn-primary self-start" disabled={pending || fresh.length === 0} onClick={add}>
            {pending ? "Adding…" : `Add ${fresh.length} ${fresh.length === 1 ? "player" : "players"}`}
          </button>
        </>
      )}
      {done && (
        <p role="status" className="text-sm">
          {done}
        </p>
      )}
    </div>
  );
}
