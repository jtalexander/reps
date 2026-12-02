import Link from "next/link";
import { positionLetters } from "@/server/formations";
import { getAccess } from "@/shared/access/server";
import { rosterAccounts } from "@/shared/accounts/server";
import { filterRoster, gradeIn, gradeLabel, gradeOf, lastGrade, LINES_MAX, rosterProblems, type AccountStatus, type RosterFilter, type RosterProblem } from "@/shared/roster/rules";
import { liveInvites, type Invite } from "@/shared/roster/invites";
import { programOf, programSpots, type ProgramTeam } from "@/shared/roster/program";
import { permittedTeams } from "@/shared/access/server";
import { listRoster, type RosterPlayer } from "@/shared/roster/server";
import { requestOrigin } from "@/lib/origin";
import {
  addPlayersAction,
  bulkRosterAction,
  cancelInviteAction,
  confirmGuardianAction,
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
import { GroupToggle, SelectAll } from "./bulk-tools";

export const metadata = { title: "Roster" };

/** What the Grade box shows: the grade while in school (1 to 12), otherwise the class year. */
function gradeInput(classYear: number | null, today: Date): string {
  const g = gradeOf(classYear, today);
  return g === null ? "" : g >= 1 && g <= 12 ? String(g) : String(classYear);
}

/** The fall season a coach would start next: this year's until the end of July, then next year's. */
const nextSeason = (today: Date) => today.getUTCFullYear() + (today.getUTCMonth() >= 7 ? 1 : 0);

const STATUS_LABEL: Record<AccountStatus, string> = { account: "Has an account", invited: "Invited", not_invited: "Not invited" };
const one = (v: unknown) => (typeof v === "string" ? v : "");

export default async function Roster({ params, searchParams }: PageProps<"/t/[teamId]/roster">) {
  const { teamId } = await params;
  const sp = await searchParams;
  const asked = Number(one(sp.season));
  const status0 = one(sp.status);
  const filter: RosterFilter = { q: one(sp.q), grade: one(sp.grade), position: one(sp.pos), status: status0 in STATUS_LABEL ? (status0 as AccountStatus) : "", also: one(sp.also), parent: one(sp.parent) };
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
  const onTeams = new Map<string, Set<string>>(); // personId -> the program's other teams they're on
  for (const s of spots) if (s.active && s.teamId !== teamId) onTeams.set(s.personId, (onTeams.get(s.personId) ?? new Set()).add(s.teamId));
  const mayTick = others.length ? await permittedTeams(access.user.id, others.map((t) => t.id), "roster.manage") : new Set<string>();
  const here = new Set(list.map((p) => p.personId));
  const notHere = [...new Map(spots.filter((s) => s.active && !here.has(s.personId)).map((s) => [s.personId, s])).values()];
  const removed = everyone.filter((p) => !p.active);
  const season = Number.isInteger(asked) && Math.abs(asked - today.getUTCFullYear()) <= 1 ? asked : nextSeason(today);
  const grade = (p: RosterPlayer) => gradeLabel(gradeOf(p.classYear, today));
  const statusOf = (p: RosterPlayer): AccountStatus => (accounts.has(p.id) ? "account" : invites.has(p.id) ? "invited" : "not_invited");
  const shown = filterRoster(list, filter, { today, status: statusOf, teamsOf: (p) => onTeams.get(p.personId) });
  const uninvited = list.filter((p) => statusOf(p) === "not_invited").length;
  const invitedShown = shown.filter((p) => statusOf(p) === "invited").length;
  const claimed = list.filter((p) => accounts.has(p.id)).length;
  const problems = rosterProblems(list, letters);
  const unknownFor = new Map(problems.flatMap((x) => (x.kind === "unknown_position" ? [[x.player.id, x.positions] as const] : [])));
  const grades = [...new Set(list.map((p) => gradeOf(p.classYear, today)).filter((g): g is number => g !== null && g >= 1 && g <= 12))].sort((a, b) => a - b);
  const positions = [...new Set([...letters, ...list.flatMap((p) => p.positions)])].sort();
  const query = new URLSearchParams(Object.entries({ q: filter.q, grade: filter.grade, pos: filter.position, also: filter.also, parent: filter.parent }).filter(([, v]) => v) as Array<[string, string]>);
  const filtering = Boolean(filter.q || filter.grade || filter.position || filter.status || filter.also || filter.parent);
  const n = Number(one(sp.n)) || 0;
  const flash =
    sp.email === "bad"
      ? "That parent email doesn't look right, so it wasn't saved. Everything else was."
      : sp.added !== undefined
      ? `Added ${one(sp.added)} ${one(sp.added) === "1" ? "player" : "players"}.${sp.cut ? ` ${one(sp.cut)} more lines were past the ${LINES_MAX}-player limit and left out: add them in a second paste.` : ""}`
      : sp.bulk === "none"
        ? "Tick at least one player first."
        : sp.bulk === "invite"
          ? `Made ${n} invite ${n === 1 ? "link" : "links"}.`
          : sp.bulk === "remove"
            ? `Took ${n} off the roster (history kept).`
            : sp.bulk === "on" || sp.bulk === "off"
              ? `${sp.bulk === "on" ? "Put" : "Took"} ${n} ${n === 1 ? "player" : "players"} ${sp.bulk === "on" ? "on" : "off"} the other team.`
              : null;

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-4xl">Roster</h1>
        <p className="mt-1 text-sm text-muted">
          Each player gets their own invite link: they open it to make their account (a username, a password and a parent or guardian&apos;s email). A link works once, only for that player, for 30 days. First name and last initial is enough. Open a player to edit them; <b>Remove</b> keeps their answers, <b>Delete for good</b> erases them and their account.
        </p>
        <p className="mt-1 text-sm text-muted">
          {list.length} {list.length === 1 ? "player" : "players"}, {claimed} with an account. Grades move up by themselves on July 1.
        </p>
        {!canEdit && <p className="mt-1 text-sm text-muted">The head coach, admins and coordinators change the roster.</p>}
        {flash && (
          <p role="status" className="mt-2 rounded-lg bg-ok-bg px-3 py-2 text-sm">
            {flash}
          </p>
        )}
      </div>
      {problems.length > 0 && <RosterChecks problems={problems} letters={letters} />}
      {canEdit && (
        <details className="card p-4" open={list.length === 0}>
          <summary className="cursor-pointer font-semibold">Add players</summary>
          <div className="mt-3 flex flex-col gap-4">
            <form action={addPlayersAction.bind(null, teamId)} className="flex flex-col gap-3">
              <label className="label" htmlFor="players">
                Paste, one per line: name, number, then positions after a comma (up to {LINES_MAX})
              </label>
              <textarea id="players" name="players" rows={4} className="input py-2 font-mono text-sm" placeholder={"Sam K 7, QB\nJayden R 12, X Z\nMarcus T 22, RB"} />
              {letters.length > 0 && <p className="text-sm text-muted">Positions are the letters in your plays and formations: {letters.join(" ")}</p>}
              <button className="btn btn-primary self-start">Add</button>
            </form>
            <RosterUpload teamId={teamId} roster={list.map((p) => ({ name: p.name, jersey: p.jersey }))} />
          </div>
        </details>
      )}

      {list.length > 0 && (
        <section className="flex flex-col gap-3">
          <form method="get" className="card flex flex-wrap items-end gap-2 p-3">
            <div className="min-w-40 flex-1">
              <label className="label" htmlFor="q">
                Find
              </label>
              <input id="q" name="q" defaultValue={filter.q} className="input" placeholder="Name or number" />
            </div>
            <Select name="grade" label="Grade" value={filter.grade} options={[...grades.map((g) => [String(g), gradeLabel(g)] as [string, string]), ["none", "Not set"]]} />
            <Select name="pos" label="Position" value={filter.position} options={positions.map((p) => [p, p] as [string, string])} />
            <Select name="status" label="Account" value={filter.status} options={Object.entries(STATUS_LABEL) as Array<[string, string]>} />
            <Select name="parent" label="Parent email" value={filter.parent} options={[["yes", "On file"], ["no", "Missing"]]} />
            {others.length > 0 && <Select name="also" label="Also on" value={filter.also} options={[...others.map((t) => [t.id, t.name] as [string, string]), ["none", "No other team"]]} />}
            <button className="btn btn-ghost">Show</button>
            {filtering && (
              <Link href={`/t/${teamId}/roster`} className="btn text-sm text-muted underline">
                Clear
              </Link>
            )}
          </form>

          {canEdit && (
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
              <form id="bulk" action={bulkRosterAction.bind(null, teamId)} className="flex flex-wrap items-center gap-2">
                <SelectAll form="bulk" count={shown.length} />
                <select name="do" className="input w-auto py-1.5 text-sm" aria-label="What to do with the ticked players" defaultValue="invite">
                  <option value="invite">Make invite links</option>
                  {others
                    .filter((t) => mayTick.has(t.id))
                    .flatMap((t) => [
                      <option key={`on${t.id}`} value={`on:${t.id}`}>
                        Put on {t.name}
                      </option>,
                      <option key={`off${t.id}`} value={`off:${t.id}`}>
                        Take off {t.name}
                      </option>,
                    ])}
                  <option value="remove">Remove from {team.name}</option>
                </select>
                <button className="btn btn-primary text-sm">Apply to ticked</button>
              </form>
              {uninvited > 0 && (
                <form action={inviteEveryoneAction.bind(null, teamId)}>
                  <button className="btn btn-ghost text-sm">
                    Make links for all {uninvited} without one
                  </button>
                </form>
              )}
              {invitedShown > 0 && (
                <a href={`/t/${teamId}/roster/links${query.size ? `?${query}` : ""}`} className="btn btn-ghost text-sm" download>
                  Download {invitedShown} invite {invitedShown === 1 ? "link" : "links"} (CSV)
                </a>
              )}
            </div>
          )}

          <p className="text-sm text-muted">
            {filtering ? `Showing ${shown.length} of ${list.length}.` : `${list.length} ${list.length === 1 ? "player" : "players"}.`} {canEdit && "Open a player to edit them."}
          </p>
          <ul className="card divide-y divide-line">
            {shown.map((p) => {
              const row = (
                <span className="flex flex-1 flex-wrap items-center gap-x-4 gap-y-0.5 py-2">
                  <span className="min-w-36 flex-1 font-semibold">{p.name}</span>
                  <span className="w-12 tabular-nums text-muted">{p.jersey ? `#${p.jersey}` : <span className="text-bad">no #</span>}</span>
                  <span className="w-14 text-muted">{grade(p)}</span>
                  <span className="w-24 text-muted">{p.positions.join(" ") || "no positions"}</span>
                  {others.length > 0 && <span className="w-36 text-sm text-muted">{teamNames(others, onTeams.get(p.personId)) || "Only this team"}</span>}
                  <span className="w-28 text-sm text-muted">{STATUS_LABEL[statusOf(p)]}</span>
                </span>
              );
              return (
                <li key={p.id} className="flex items-start gap-3 px-3">
                  {canEdit && <input type="checkbox" name="ids" value={p.id} form="bulk" className="mt-3" aria-label={`Select ${p.name}`} />}
                  {canEdit ? (
                    <details className="flex-1">
                      <summary className="flex cursor-pointer list-none items-center">{row}</summary>
                      <div className="pb-3">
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
                          <div className="min-w-56 flex-1">
                            <label className="label">Parent email</label>
                            <input name="guardianEmail" type="email" defaultValue={p.guardianEmail ?? ""} className="input" placeholder="parent@example.com" autoComplete="off" />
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
                        {!p.guardianEmail && accounts.get(p.id)?.guardianEmail && (
                          <form action={confirmGuardianAction.bind(null, teamId, p.id)} className="mt-2 flex flex-wrap items-center gap-2 border-t border-line pt-2 text-sm">
                            <span>
                              {p.name} typed <b>{accounts.get(p.id)!.guardianEmail}</b> as their parent&apos;s email. It isn&apos;t used for consent until you confirm it (or type the right one above).
                            </span>
                            <button className="btn btn-ghost text-sm">Confirm</button>
                          </form>
                        )}
                        {others.length > 0 && <TeamTicks teamId={teamId} personId={p.personId} others={others} on={onTeams.get(p.personId)} may={mayTick} />}
                        {accounts.has(p.id) ? (
                          <AccountControls teamId={teamId} playerId={p.id} playerName={p.name} username={accounts.get(p.id)!.username ?? ""} />
                        ) : (
                          <InviteRow teamId={teamId} player={p} invite={invites.get(p.id)} url={`${origin ?? ""}/i/${invites.get(p.id)?.code}`} team={team.name} />
                        )}
                      </div>
                    </details>
                  ) : (
                    row
                  )}
                </li>
              );
            })}
            {shown.length === 0 && <li className="px-3 py-3 text-sm text-muted">Nobody matches. Clear the filters to see everyone.</li>}
          </ul>
        </section>
      )}

      {canEdit && notHere.length > 0 && (
        <details className="card p-4">
          <summary className="cursor-pointer font-semibold">
            In the program, not on {team.name} ({notHere.length})
          </summary>
          <p className="mt-1 text-sm text-muted">Add a player and they keep their account and invite link; their number and positions start as on their other team.</p>
          <ul className="mt-2 divide-y divide-line">
            {notHere.map((s) => (
              <li key={s.personId} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-1.5">
                <span className="min-w-32 flex-1">{s.name}</span>
                <span className="w-14 text-sm text-muted">{gradeLabel(gradeOf(s.classYear, today))}</span>
                <span className="text-sm text-muted">{teamNames(others, new Set([s.teamId, ...(onTeams.get(s.personId) ?? [])]))}</span>
                <form action={setOnTeamAction.bind(null, teamId, s.personId, teamId, true)}>
                  <button className="btn btn-ghost text-sm">Add to {team.name}</button>
                </form>
              </li>
            ))}
          </ul>
        </details>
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

/** A filter on the roster: a labelled dropdown whose blank option means "any". */
function Select({ name, label, value, options }: { name: string; label: string; value: string | undefined; options: Array<[string, string]> }) {
  return (
    <div>
      <label className="label" htmlFor={`f-${name}`}>
        {label}
      </label>
      <select id={`f-${name}`} name={name} defaultValue={value ?? ""} className="input w-auto">
        <option value="">Any</option>
        {options.map(([v, l]) => (
          <option key={v} value={v}>
            {l}
          </option>
        ))}
      </select>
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
  // grouped by their grade that fall, so a whole grade can be ticked or unticked at once
  const groups: Array<[string, RosterPlayer[]]> = [];
  for (const p of sorted) {
    const label = gradeLabel(fall(p)) || "No grade";
    const g = groups.find(([l]) => l === label);
    if (g) g[1].push(p);
    else groups.push([label, [p]]);
  }
  return (
    <details className="card p-4">
      <summary className="cursor-pointer font-semibold">Start the {season} season</summary>
      <form id="season" action={startSeasonAction.bind(null, teamId)} className="mt-2 flex flex-col gap-3">
        <p className="text-sm text-muted">
          Untick anyone who isn&apos;t coming back: they come off the roster and keep their history (Restore brings them back). Grades below are for fall {season}.
          {leaving > 0 && ` ${leaving} will be past ${last === 12 ? "12th grade" : `${last}th grade`} and start unticked.`}
          {noGrade > 0 && ` ${noGrade} have no grade set.`} Then check numbers and positions above. Starting the{" "}
          <Link href={`?season=${season === nextSeason(new Date()) ? season - 1 : season + 1}`} className="underline">
            {season === nextSeason(new Date()) ? season - 1 : season + 1} season
          </Link>{" "}
          instead?
        </p>
        {groups.map(([label, list]) => (
          <fieldset key={label} className="flex flex-col gap-1 border-t border-line pt-2">
            <legend className="flex w-full flex-wrap items-center justify-between gap-2 text-sm font-semibold">
              <span>
                {label} ({list.length})
              </span>
              <GroupToggle form="season" group={label} label={label} />
            </legend>
            <ul className="grid gap-x-6 gap-y-1 sm:grid-cols-2 lg:grid-cols-3">
              {list.map((p) => (
                <li key={p.id}>
                  <label className="flex items-center gap-2">
                    <input type="checkbox" name="returning" value={p.id} data-group={label} defaultChecked={(fall(p) ?? 0) <= last} />
                    <span className="flex-1">
                      {p.name} {p.jersey && <span className="text-muted">#{p.jersey}</span>}
                    </span>
                  </label>
                </li>
              ))}
            </ul>
          </fieldset>
        ))}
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
  // a big program can have dozens in one line: show the first dozen and a count
  const names = (ps: Array<{ name: string }>) => (ps.length > 12 ? `${ps.slice(0, 12).map((p) => p.name).join(", ")} and ${ps.length - 12} more` : ps.map((p) => p.name).join(", "));
  const shared = problems.filter((x): x is Extract<RosterProblem, { kind: "shared_number" }> => x.kind === "shared_number");
  const unknown = problems.filter((x): x is Extract<RosterProblem, { kind: "unknown_position" }> => x.kind === "unknown_position");
  const unknownLetters = [...new Set(unknown.flatMap((u) => u.positions))].sort();
  return (
    <div className="card flex flex-col gap-1 p-4 text-sm">
      <p className="font-semibold">To fix</p>
      <p className="text-muted">Film breakdown tells players apart by jersey number and knows where they line up by their positions; parents get links and consent requests at the email on the roster.</p>
      <ul className="mt-1 flex list-disc flex-col gap-1 pl-5">
        {shared.slice(0, 8).map((x) => (
          <li key={`n${x.number}`}>
            #{x.number} is on {names(x.players)}.
          </li>
        ))}
        {shared.length > 8 && <li>{shared.length - 8} more numbers are worn by more than one player. Search a number below to see who.</li>}
        {problems.map((x) => (x.kind === "no_number" ? <li key="none">No number: {names(x.players)}.</li> : null))}
        {problems.map((x) =>
          x.kind === "no_guardian" ? (
            <li key="parent">
              No parent email: {names(x.players)}. Invite links, consent and password resets go to the parent email on the roster.
            </li>
          ) : null,
        )}
        {unknown.length > 0 && (
          <li>
            Positions no play or formation uses ({unknownLetters.join(" ")}): {names(unknown.map((u) => u.player))}. Yours are {letters.join(" ")}. Filter by position below to fix them together.
          </li>
        )}
      </ul>
    </div>
  );
}
