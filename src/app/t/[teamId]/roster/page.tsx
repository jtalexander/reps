import Link from "next/link";
import { positionLetters } from "@/server/formations";
import { getAccess } from "@/shared/access/server";
import { rosterAccounts } from "@/shared/accounts/server";
import { gradeIn, gradeLabel, gradeOf, lastGrade, rosterProblems, type RosterProblem } from "@/shared/roster/rules";
import { liveInvites, type Invite } from "@/shared/roster/invites";
import { programOf, programSpots, type ProgramTeam } from "@/shared/roster/program";
import { permittedTeams } from "@/shared/access/server";
import { listRoster, type RosterPlayer } from "@/shared/roster/server";
import { requestOrigin } from "@/lib/origin";
import {
  addPlayersAction,
  cancelInviteAction,
  deletePlayerAction,
  inviteEveryoneAction,
  makeInviteAction,
  removePlayerAction,
  restorePlayerAction,
  setOnTeamAction,
  startSeasonAction,
  updatePlayerAction,
} from "../actions";
import { InviteLink } from "./invite-link";
import { AccountControls } from "./account-controls";
import { ConfirmButton } from "./confirm-button";
import { RosterUpload } from "./upload";

export const metadata = { title: "Roster" };

/** What the Grade box shows: the grade while in school (1 to 12), otherwise the class year. */
function gradeInput(classYear: number | null, today: Date): string {
  const g = gradeOf(classYear, today);
  return g === null ? "" : g >= 1 && g <= 12 ? String(g) : String(classYear);
}

/** The fall season a coach would start next: this year's until the end of July, then next year's. */
const nextSeason = (today: Date) => today.getUTCFullYear() + (today.getUTCMonth() >= 7 ? 1 : 0);

export default async function Roster({ params, searchParams }: PageProps<"/t/[teamId]/roster">) {
  const { teamId } = await params;
  const asked = Number((await searchParams).season);
  const access = await getAccess(teamId);
  const { team } = access;
  const canEdit = access.can("roster.manage");
  const today = new Date();
  const [everyone, accounts, letters, invites, origin] = await Promise.all([listRoster(teamId, { includeRemoved: true }), rosterAccounts(teamId), positionLetters(teamId), liveInvites(teamId), requestOrigin()]);
  const list = everyone.filter((p) => p.active);
  // a program with several teams: one roster, a tick per team
  const program = await programOf(teamId);
  const others = program && program.teams.length > 1 ? program.teams.filter((t) => t.id !== teamId) : [];
  const spots = others.length ? await programSpots(teamId) : [];
  const onTeams = new Map<string, Set<string>>(); // personId -> teams they're on
  for (const sp of spots) if (sp.active) onTeams.set(sp.personId, (onTeams.get(sp.personId) ?? new Set()).add(sp.teamId));
  const mayTick = others.length ? await permittedTeams(access.user.id, others.map((t) => t.id), "roster.manage") : new Set<string>();
  const here = new Set(list.map((p) => p.personId));
  const notHere = [...new Map(spots.filter((sp) => sp.active && !here.has(sp.personId)).map((sp) => [sp.personId, sp])).values()];
  const removed = everyone.filter((p) => !p.active);
  const season = Number.isInteger(asked) && Math.abs(asked - today.getUTCFullYear()) <= 1 ? asked : nextSeason(today);
  const grade = (p: RosterPlayer) => gradeLabel(gradeOf(p.classYear, today));
  const uninvited = list.filter((p) => !accounts.has(p.id) && !invites.has(p.id)).length;
  const status = (p: RosterPlayer) => (accounts.has(p.id) ? "Has an account" : invites.has(p.id) ? "Invited" : "Not invited");
  const claimed = list.filter((p) => accounts.has(p.id)).length;
  const problems = rosterProblems(list, letters);
  const unknownFor = new Map(problems.flatMap((x) => (x.kind === "unknown_position" ? [[x.player.id, x.positions] as const] : [])));
  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-4xl">Roster</h1>
        <p className="mt-1 text-sm text-muted">
          Each player gets their own invite link: send it by text or email, and they open it to make their account (a username, a password and a parent or guardian&apos;s email). A link works once, only for that player, for 30 days. First name and last initial is enough. <b>Remove</b> takes a player off the roster but keeps their answers; <b>Delete for good</b> erases them, everything they did and their account.
        </p>
        <p className="mt-1 text-sm text-muted">
          {claimed} of {list.length} {list.length === 1 ? "player has" : "players have"} made an account. Grades move up by themselves on July 1.
        </p>
        {canEdit && uninvited > 0 && (
          <form action={inviteEveryoneAction.bind(null, teamId)} className="mt-2">
            <button className="btn btn-primary">
              Make invite links for {uninvited} {uninvited === 1 ? "player" : "players"} without one
            </button>
          </form>
        )}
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
      {canEdit && <RosterUpload teamId={teamId} roster={list.map((p) => ({ name: p.name, jersey: p.jersey }))} />}
      {list.length > 0 && !canEdit && (
        <ul className="card divide-y divide-line">
          {list.map((p) => (
            <li key={p.id} className="flex flex-wrap gap-x-4 gap-y-1 px-3 py-2">
              <span className="min-w-32 flex-1">{p.name}</span>
              <span className="w-12 tabular-nums text-muted">{p.jersey ? `#${p.jersey}` : "no #"}</span>
              <span className="min-w-24 text-muted">{p.positions.join(" ") || "no positions"}</span>
              <span className="w-20 text-muted">{grade(p)}</span>
              <span className="text-sm text-muted">{status(p)}</span>
              {others.length > 0 && <span className="text-sm text-muted">{teamNames(others, onTeams.get(p.personId)) || "Only this team"}</span>}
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
                <div className="w-24">
                  <label className="label">Grade</label>
                  <input name="grade" defaultValue={gradeInput(p.classYear, today)} className="input" placeholder="7 or 2031" title={p.classYear ? `Class of ${p.classYear}` : "A grade (7, Jr) or the class year (2031)"} />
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
              {others.length > 0 && <TeamTicks teamId={teamId} personId={p.personId} others={others} on={onTeams.get(p.personId)} may={mayTick} />}
              {accounts.has(p.id) ? (
                <AccountControls teamId={teamId} playerId={p.id} playerName={p.name} username={accounts.get(p.id)!.username ?? ""} />
              ) : (
                <InviteRow teamId={teamId} player={p} invite={invites.get(p.id)} url={origin ? `${origin}/i/${invites.get(p.id)?.code}` : `/i/${invites.get(p.id)?.code}`} team={team.name} />
              )}
            </li>
          ))}
        </ul>
      )}
      {canEdit && notHere.length > 0 && (
        <section className="card flex flex-col gap-2 p-4">
          <h2 className="font-semibold">In the program, not on {team.name}</h2>
          <p className="text-sm text-muted">Add a player and they keep their account and invite link; their number and positions start as on their other team.</p>
          <ul className="divide-y divide-line">
            {notHere.map((sp) => (
              <li key={sp.personId} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-1.5">
                <span className="min-w-32 flex-1">{sp.name}</span>
                <span className="text-sm text-muted">{teamNames(others, onTeams.get(sp.personId))}</span>
                <form action={setOnTeamAction.bind(null, teamId, sp.personId, teamId, true)}>
                  <button className="btn btn-ghost text-sm">Add to {team.name}</button>
                </form>
              </li>
            ))}
          </ul>
        </section>
      )}
      {canEdit && list.length > 0 && <NextSeason teamId={teamId} season={season} players={list} last={lastGrade(team.level) ?? 12} />}
      {canEdit && removed.length > 0 && (
        <details className="card p-4">
          <summary className="cursor-pointer font-semibold">Removed players ({removed.length})</summary>
          <p className="mt-1 text-sm text-muted">Off the roster, with their history kept. Restore puts a player back.</p>
          <ul className="mt-2 divide-y divide-line">
            {removed.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-1.5">
                <span className="min-w-32 flex-1">{p.name}</span>
                <span className="w-12 tabular-nums text-muted">{p.jersey ? `#${p.jersey}` : ""}</span>
                <span className="w-24 text-muted">{grade(p) || (p.classYear ? `Class of ${p.classYear}` : "")}</span>
                <form action={restorePlayerAction.bind(null, teamId, p.id)}>
                  <button className="btn btn-ghost text-sm">Restore</button>
                </form>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

/**
 * Start a new season: tick who is coming back. Players past the team's last
 * grade that fall (a middle school's 9th graders, a high school's graduates)
 * start unticked; everyone else ticked. Grades are shown as they will be that fall.
 */
function NextSeason({ teamId, season, players, last }: { teamId: string; season: number; players: RosterPlayer[]; last: number }) {
  const yearEnd = season + 1;
  const fall = (p: RosterPlayer) => (p.classYear ? gradeIn(p.classYear, yearEnd) : null);
  const sorted = [...players].sort((a, b) => (fall(b) ?? -99) - (fall(a) ?? -99) || a.name.localeCompare(b.name));
  const leaving = sorted.filter((p) => (fall(p) ?? 0) > last).length;
  const noGrade = sorted.filter((p) => !p.classYear).length;
  return (
    <details className="card p-4">
      <summary className="cursor-pointer font-semibold">Start the {season} season</summary>
      <form action={startSeasonAction.bind(null, teamId)} className="mt-2 flex flex-col gap-3">
        <p className="text-sm text-muted">
          Untick anyone who isn&apos;t coming back: they come off the roster and keep their history (Restore brings them back). Grades below are for fall {season}.
          {leaving > 0 && ` ${leaving} will be past ${last === 12 ? "12th grade" : `${last}th grade`} and start unticked.`}
          {noGrade > 0 && ` ${noGrade} have no grade set.`} Then check numbers and positions above. Starting the{" "}
          <Link href={`?season=${season === nextSeason(new Date()) ? season - 1 : season + 1}`} className="underline">
            {season === nextSeason(new Date()) ? season - 1 : season + 1} season
          </Link>{" "}
          instead?
        </p>
        <ul className="grid gap-x-6 gap-y-1 sm:grid-cols-2">
          {sorted.map((p) => (
            <li key={p.id}>
              <label className="flex items-center gap-2">
                <input type="checkbox" name="returning" value={p.id} defaultChecked={(fall(p) ?? 0) <= last} />
                <span className="flex-1">
                  {p.name} {p.jersey && <span className="text-muted">#{p.jersey}</span>}
                </span>
                <span className="text-sm text-muted">{gradeLabel(fall(p)) || "no grade"}</span>
              </label>
            </li>
          ))}
        </ul>
        <ConfirmButton formAction={startSeasonAction.bind(null, teamId)} message={`Start the ${season} season? Unticked players come off the roster (their history is kept).`} className="btn btn-primary self-start">
          Start the {season} season
        </ConfirmButton>
      </form>
    </details>
  );
}

const teamNames = (teams: ProgramTeam[], on: Set<string> | undefined) =>
  teams
    .filter((t) => on?.has(t.id))
    .map((t) => t.name)
    .join(", ");

/** The program's other teams: tick to put this player on one, untick to take them off (their history there stays). */
function TeamTicks({ teamId, personId, others, on, may }: { teamId: string; personId: string; others: ProgramTeam[]; on: Set<string> | undefined; may: Set<string> }) {
  return (
    <div className="mt-2 flex flex-wrap items-center gap-2 border-t border-line pt-2 text-sm">
      <span className="text-muted">Also on:</span>
      {others.map((t) => {
        const ticked = Boolean(on?.has(t.id));
        return (
          <form key={t.id} action={setOnTeamAction.bind(null, teamId, personId, t.id, !ticked)}>
            <button
              className={`btn text-sm ${ticked ? "btn-primary" : "btn-ghost"}`}
              disabled={!may.has(t.id)}
              aria-pressed={ticked}
              title={may.has(t.id) ? (ticked ? `Take off ${t.name}` : `Put on ${t.name}`) : `Only ${t.name}'s head coach, admins and coordinators change its roster`}
            >
              {ticked ? "✓ " : ""}
              {t.name}
            </button>
          </form>
        );
      })}
    </div>
  );
}

/** A player without an account: their invite link, or a button to make one. */
function InviteRow({ teamId, player, invite, url, team }: { teamId: string; player: RosterPlayer; invite: Invite | undefined; url: string; team: string }) {
  const day = (d: Date) => d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
  if (!invite) {
    return (
      <form action={makeInviteAction.bind(null, teamId, player.id)} className="mt-2 flex flex-wrap items-center gap-2 border-t border-line pt-2 text-sm">
        <span className="text-muted">No account yet. Not invited.</span>
        <button className="btn btn-ghost text-sm">Make invite link</button>
      </form>
    );
  }
  return (
    <div className="mt-2 flex flex-col gap-1 border-t border-line pt-2 text-sm">
      <span className="text-muted">
        Invited {day(invite.createdAt)}, no account yet. The link works until {day(invite.expiresAt)}; a new link replaces it.
      </span>
      <InviteLink url={url} name={player.name} team={team} />
      <span className="flex flex-wrap gap-2">
        <form action={makeInviteAction.bind(null, teamId, player.id)}>
          <button className="btn text-sm text-muted underline">New link</button>
        </form>
        <form action={cancelInviteAction.bind(null, teamId, player.id)}>
          <button className="btn text-sm text-muted underline">Cancel link</button>
        </form>
      </span>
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
