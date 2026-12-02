import Link from "next/link";
import { positionLetters } from "@/server/formations";
import { getAccess } from "@/shared/access/server";
import { rosterAccounts } from "@/shared/accounts/server";
import { rosterProblems, type RosterProblem } from "@/shared/roster/rules";
import { listRoster } from "@/shared/roster/server";
import { addPlayersAction, deletePlayerAction, removePlayerAction, updatePlayerAction } from "../actions";
import { AccountControls } from "./account-controls";
import { ConfirmButton } from "./confirm-button";

export const metadata = { title: "Roster" };

export default async function Roster({ params }: PageProps<"/t/[teamId]/roster">) {
  const { teamId } = await params;
  const access = await getAccess(teamId);
  const { team } = access;
  const canEdit = access.can("roster.manage");
  const [list, accounts, letters] = await Promise.all([listRoster(teamId), rosterAccounts(teamId), positionLetters(teamId)]);
  const claimed = list.filter((p) => accounts.has(p.id)).length;
  const problems = rosterProblems(list, letters);
  const unknownFor = new Map(problems.flatMap((x) => (x.kind === "unknown_position" ? [[x.player.id, x.positions] as const] : [])));
  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-4xl">Roster</h1>
        <p className="mt-1 text-sm text-muted">
          Players join at <strong>/join</strong> with code <span className="font-mono font-bold tracking-widest">{team.joinCode}</span>, pick their name, and make their own account (a username, a password and a parent or guardian&apos;s email). Once a name has an account, nobody else can use it. First name and last initial is enough. <b>Remove</b> takes a player off the roster but keeps their answers; <b>Delete for good</b> erases them, everything they did and their account.
        </p>
        <p className="mt-1 text-sm text-muted">
          {claimed} of {list.length} {list.length === 1 ? "player has" : "players have"} made an account.
        </p>
        {!canEdit && <p className="mt-1 text-sm text-muted">The head coach, admins and coordinators change the roster.</p>}
      </div>
      {problems.length > 0 && <RosterChecks problems={problems} letters={letters} />}
      {canEdit && (
        <form action={addPlayersAction.bind(null, teamId)} className="card flex flex-col gap-3 p-4">
          <label className="label" htmlFor="players">
            Add players — one per line: name, number, then positions after a comma
          </label>
          <textarea id="players" name="players" rows={4} className="input py-2 font-mono text-sm" placeholder={"Sam K 7, QB\nJayden R 12, X Z\nMarcus T 22, RB"} />
          {letters.length > 0 && <p className="text-sm text-muted">Positions are the letters in your plays and formations: {letters.join(" ")}</p>}
          <button className="btn btn-primary self-start">Add</button>
        </form>
      )}
      {list.length > 0 && !canEdit && (
        <ul className="card divide-y divide-line">
          {list.map((p) => (
            <li key={p.id} className="flex flex-wrap gap-x-4 gap-y-1 px-3 py-2">
              <span className="min-w-32 flex-1">{p.name}</span>
              <span className="w-12 tabular-nums text-muted">{p.jersey ? `#${p.jersey}` : "no #"}</span>
              <span className="min-w-24 text-muted">{p.positions.join(" ") || "no positions"}</span>
              <span className="text-sm text-muted">{accounts.has(p.id) ? "Has an account" : "No account yet"}</span>
            </li>
          ))}
        </ul>
      )}
      {list.length > 0 && canEdit && (
        <ul className="flex flex-col gap-2">
          {list.map((p) => (
            <li key={p.id} className="card p-3">
              <form action={updatePlayerAction.bind(null, teamId, p.id)} className="flex flex-wrap items-end gap-2">
                <div className="min-w-32 flex-1">
                  <label className="label">Name</label>
                  <input name="name" defaultValue={p.name} className="input" />
                </div>
                <div className="w-16">
                  <label className="label">#</label>
                  <input name="jersey" defaultValue={p.jersey ?? ""} className="input" inputMode="numeric" maxLength={3} />
                </div>
                <div className="min-w-28 flex-1">
                  <label className="label">Positions</label>
                  <input name="positions" defaultValue={p.positions.join(" ")} className="input uppercase" placeholder="QB" />
                  {unknownFor.has(p.id) && <span className="mt-1 block text-xs text-bad">Not in any play or formation: {unknownFor.get(p.id)!.join(" ")}</span>}
                </div>
                <button className="btn btn-ghost">Save</button>
                <Link href={`/t/${teamId}/results/${p.id}`} className="btn btn-ghost">
                  Results
                </Link>
                <button formAction={removePlayerAction.bind(null, teamId, p.id)} className="btn text-sm text-muted underline">
                  Remove
                </button>
                <ConfirmButton
                  formAction={deletePlayerAction.bind(null, teamId, p.id)}
                  message={`Delete ${p.name} and all their answers for good? This can't be undone.`}
                  className="btn text-sm text-bad underline"
                >
                  Delete for good
                </ConfirmButton>
              </form>
              {accounts.has(p.id) ? (
                <AccountControls teamId={teamId} playerId={p.id} playerName={p.name} username={accounts.get(p.id)!.username ?? ""} />
              ) : (
                <p className="mt-2 border-t border-line pt-2 text-sm text-muted">No account yet.</p>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** What to fix so film can tell who is who. */
function RosterChecks({ problems, letters }: { problems: RosterProblem[]; letters: string[] }) {
  const names = (ps: Array<{ name: string }>) => ps.map((p) => p.name).join(", ");
  return (
    <div className="card flex flex-col gap-1 p-4 text-sm">
      <p className="font-semibold">To fix</p>
      <p className="text-muted">Film breakdown tells players apart by jersey number, and knows where they line up by their positions.</p>
      <ul className="mt-1 flex list-disc flex-col gap-1 pl-5">
        {problems.map((x) =>
          x.kind === "shared_number" ? (
            <li key={`n${x.number}`}>
              #{x.number} is on {names(x.players)}.
            </li>
          ) : x.kind === "no_number" ? (
            <li key="none">No number: {names(x.players)}.</li>
          ) : (
            <li key={`p${x.player.id}`}>
              {x.player.name}: {x.positions.join(" ")} {x.positions.length === 1 ? "isn't" : "aren't"} in any play or formation ({letters.join(" ")}).
            </li>
          ),
        )}
      </ul>
    </div>
  );
}
