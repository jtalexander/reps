import { CoachTitleForm } from "./coach-title";
import { LEVELS, LEVEL_LABEL } from "@/domain/readiness";
import { term, TermsSchema } from "@/domain/terms";
import { COMMON_TREE, TREE_NUMBERS, treeFromPlaybook } from "@/domain/route-tree";
import { ROUTES } from "@/domain/routes";
import { SubmitButton } from "@/components/submit-button";
import { requireCoach } from "@/server/teams";
import { headers } from "next/headers";
import Link from "next/link";
import { asInviteRole, INVITE_ROLES, listCoaches } from "@/server/coaches";
import { asRole, ROLE_HELP, ROLE_LABEL } from "@/shared/access/permissions";
import { rosterCounts } from "@/shared/roster/server";
import { programOf } from "@/shared/roster/program";
import { teamsForUser } from "@/server/teams";
import {
  addProgramTeamAction,
  renameProgramAction,
  deleteAllPlayersAction,
  newCoachInviteAction,
  setCoachTitleAction,
  removeCoachAction,
  saveRouteTreeAction,
  saveSettingsAction,
  stopCoachInviteAction,
} from "../actions";
import { TermsEditor } from "./terms-editor";

export const metadata = { title: "Settings" };

function InviteRole({ value }: { value: (typeof INVITE_ROLES)[number] }) {
  return (
    <label className="flex flex-col gap-1 text-sm">
      <span className="label">They join as</span>
      <select name="role" defaultValue={value} className="input h-11">
        {INVITE_ROLES.map((r) => (
          <option key={r} value={r}>
            {ROLE_LABEL[r]}
          </option>
        ))}
      </select>
    </label>
  );
}

export default async function Settings({ params, searchParams }: PageProps<"/t/[teamId]/settings">) {
  const { teamId } = await params;
  const { deleted, routes, added } = await searchParams;
  const { team, role, user } = await requireCoach(teamId);
  const terms = TermsSchema.parse(team.terms ?? {});
  const fromPlaybook = team.routeTree ? null : treeFromPlaybook(team.naming?.route_tree);
  const tree = team.routeTree ?? fromPlaybook ?? COMMON_TREE;
  const treeSource = team.routeTree ? "saved" : fromPlaybook ? "playbook" : "common";
  // the head coach and admins manage the team
  const owner = role === "owner" || role === "admin";
  const coaches = await listCoaches(teamId);
  const data = await rosterCounts(teamId);
  const program = await programOf(teamId);
  const mine = new Set((await teamsForUser(user.id)).map((t) => t.id));
  const h = await headers();
  const site = `${h.get("x-forwarded-proto") ?? "https"}://${h.get("x-forwarded-host") ?? h.get("host") ?? ""}`;
  const inviteUrl = team.coachInviteCode ? `${site}/coach/join/${team.coachInviteCode}` : null;
  const inviteRole = asInviteRole(team.coachInviteRole);
  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-4xl">Settings</h1>
      <form action={saveSettingsAction.bind(null, teamId)} className="card flex flex-col gap-3 p-4">
        <h2 className="font-semibold">Team</h2>
        <div>
          <label className="label" htmlFor="name">
            Name
          </label>
          <input id="name" name="name" defaultValue={team.name} className="input" />
        </div>
        <div>
          <label className="label" htmlFor="level">
            Level
          </label>
          <select id="level" name="level" defaultValue={team.level} className="input">
            {LEVELS.map((l) => (
              <option key={l} value={l}>
                {LEVEL_LABEL[l]}
              </option>
            ))}
          </select>
          <p className="mt-1 text-xs text-muted">
            Youth: 1 read per pass play, basic route names, longer speed-round timer. Middle school: 2 reads. High school: 2 reads plus best throws vs coverages.
          </p>
        </div>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" name="allowFlip" defaultChecked={team.allowFlip} className="h-5 w-5" /> Flip some quiz diagrams so players learn plays from both sides
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" name="groupFronts" defaultChecked={team.groupFronts} className="h-5 w-5" /> Show a play drawn against several fronts (Veer vs 4-3, vs 5-2…) as one play
          with a version for each front
        </label>
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" name="shareAnswers" defaultChecked={team.shareAnswers} className="mt-0.5 h-5 w-5" />
          <span>
            Let my approved answers help Reps suggest better answers to other coaches. Reps learns the football (how a concept is run), never your team&apos;s name,
            players or results, and suggestions never say where they came from.
          </span>
        </label>
        <button className="btn btn-primary self-start">Save</button>
      </form>
      {owner && program && <ProgramTeams teamId={teamId} program={program} mine={mine} added={added === "1"} />}
      <section className="card flex flex-col gap-3 p-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="font-semibold">Coaches</h2>
          <span className="flex flex-wrap gap-x-4 gap-y-1">
            <a href={`/t/${teamId}/settings/access`} className="text-sm underline">
              Roles and what each can do
            </a>
            {owner && (
              <a href={`/t/${teamId}/settings/audit`} className="text-sm underline">
                Activity log: who did what
              </a>
            )}
          </span>
        </div>
        <ul className="flex flex-col gap-1 text-sm">
          {coaches.map((c) => (
            <li key={c.userId} className="flex flex-wrap items-center justify-between gap-2 border-t border-line py-1.5">
              <span>
                <b>{c.name}</b> <span className="text-muted">{c.email}</span>
                {c.userId === user.id && <span className="text-xs text-muted"> · you</span>}
                <span className="block text-muted">
                  {ROLE_LABEL[asRole(c.role)]}
                  {c.title ? ` · ${c.title}` : ""}
                </span>
              </span>
              {owner && <CoachTitleForm name={c.name} title={c.title} save={setCoachTitleAction.bind(null, teamId, c.userId)} />}
              {owner && c.role !== "owner" && (
                <form action={removeCoachAction.bind(null, teamId, c.userId)}>
                  <button className="text-sm text-muted underline">Remove</button>
                </form>
              )}
            </li>
          ))}
        </ul>
        <p className="text-xs text-muted">
          A title is only a label: what the coach is called on your staff. It doesn&apos;t change what they can do. To change that, use{" "}
          <a href={`/t/${teamId}/settings/access`} className="underline">
            Roles and what each can do
          </a>
          .
        </p>
        {owner ? (
          <div className="flex flex-col gap-2 border-t border-line pt-3">
            <h3 className="text-sm font-semibold">Invite a coach</h3>
            <p className="text-sm text-muted">Pick the role the link gives, then send the link. Whoever opens it signs in or makes an account and joins with that role. Make a new link to invite someone with a different role.</p>
            {inviteUrl ? (
              <>
                <p className="text-sm">
                  This link adds a coach as <b>{ROLE_LABEL[inviteRole]}</b>: {ROLE_HELP[inviteRole]}
                </p>
                <p className="border border-line bg-card px-3 py-2 font-mono text-sm break-all select-all">{inviteUrl}</p>
                <div className="flex flex-wrap items-end gap-3">
                  <form action={newCoachInviteAction.bind(null, teamId)} className="flex flex-wrap items-end gap-2">
                    <InviteRole value={inviteRole} />
                    <button className="text-sm underline">Make a new link (the old one stops working)</button>
                  </form>
                  <form action={stopCoachInviteAction.bind(null, teamId)}>
                    <button className="text-sm text-muted underline">Turn the link off</button>
                  </form>
                </div>
              </>
            ) : (
              <form action={newCoachInviteAction.bind(null, teamId)} className="flex flex-wrap items-end gap-3">
                <InviteRole value="coach" />
                <button className="btn btn-outline">Make an invite link</button>
              </form>
            )}
          </div>
        ) : (
          <p className="text-sm text-muted">The head coach or an admin adds and removes coaches.</p>
        )}
      </section>

      <section id="players" className="card flex flex-col gap-3 p-4">
        <h2 className="font-semibold">Player data</h2>
        <p className="text-sm">
          For each player Reps keeps only what coaching needs: the name and positions you enter (first name and last initial is enough), their answers and practice
          schedule, lessons they&apos;ve read, questions they ask the playbook and questions they flag. No email, password, birthday or contact information.{" "}
          <Link className="underline" href="/privacy">
            What players and parents see
          </Link>
        </p>
        <p className="text-sm text-muted">
          {data.players} player{data.players === 1 ? "" : "s"} on file{data.removed ? `, ${data.removed} removed from the roster but still holding their answers` : ""}. To
          delete one player and everything about them, use <b>Delete for good</b> on the Roster.
        </p>
        {typeof deleted === "string" && (
          <p className={`px-3 py-2 text-sm ${deleted === "no" ? "bg-warn-bg text-warn" : "bg-ok-bg text-ok"}`}>
            {deleted === "no" ? "Nothing was deleted: type DELETE to confirm." : `Deleted ${deleted} players and all their data.`}
          </p>
        )}
        {role === "owner" && data.players > 0 && (
          <form action={deleteAllPlayersAction.bind(null, teamId)} className="flex flex-wrap items-end gap-2">
            <div>
              <label className="label" htmlFor="confirm">
                Delete every player on this team and all their data. Type DELETE
              </label>
              <input id="confirm" name="confirm" className="input w-40" autoComplete="off" />
            </div>
            <button className="btn btn-outline text-bad">Delete all player data</button>
          </form>
        )}
      </section>

      <section id="routes" className="card flex flex-col gap-3 p-4">
        <h2 className="font-semibold">Route tree</h2>
        <p className="text-sm text-muted">
          How your team numbers its routes. Football basics teaches your players this tree (in your route names from Your terminology below), so the numbers they learn match
          your huddle.
        </p>
        {routes === "saved" && <p className="bg-ok-bg px-3 py-2 text-sm text-ok">Saved. Football basics now teaches this tree.</p>}
        {treeSource === "playbook" && (
          <p className="bg-suggest-bg px-3 py-2 text-sm text-suggest">Reps found this route tree in your playbook. Check it and save it to use it.</p>
        )}
        {treeSource === "common" && <p className="bg-warn-bg px-3 py-2 text-sm text-warn">Not set yet. This is a common tree to start from: change what&apos;s different, then save.</p>}
        <form action={saveRouteTreeAction.bind(null, teamId)} className="flex flex-col gap-3">
          <div className="flex flex-wrap gap-4 text-sm">
            <label className="flex items-center gap-2">
              <input type="radio" name="numbered" value="yes" defaultChecked={tree.numbered} className="h-4 w-4" /> We number our routes
            </label>
            <label className="flex items-center gap-2">
              <input type="radio" name="numbered" value="no" defaultChecked={!tree.numbered} className="h-4 w-4" /> We call routes by name only
            </label>
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {TREE_NUMBERS.map((n) => (
              <label key={n} className="flex items-center gap-2 text-sm">
                <span className="w-6 text-right font-mono font-bold">{n}</span>
                <select name={`route_${n}`} defaultValue={tree.routes.find((r) => r.n === n)?.route ?? ""} className="input">
                  <option value="">not used</option>
                  {ROUTES.filter((r) => r.key !== "screen").map((r) => (
                    <option key={r.key} value={r.key}>
                      {term(terms, "routes", r.key)}
                    </option>
                  ))}
                </select>
              </label>
            ))}
          </div>
          <SubmitButton className="btn btn-primary self-start" pending="Saving…">
            Save route tree
          </SubmitButton>
        </form>
      </section>

      <TermsEditor teamId={teamId} initial={terms} />
    </div>
  );
}

/**
 * The program's teams (Varsity, JV Blue, Freshman...): the head coach and admins
 * add one here. A single team sees only the button; names and the program appear
 * once there are two.
 */
function ProgramTeams({ teamId, program, mine, added }: { teamId: string; program: { name: string; teams: Array<{ id: string; name: string }> }; mine: Set<string>; added: boolean }) {
  const several = program.teams.length > 1;
  return (
    <section className="card flex flex-col gap-3 p-4">
      <h2 className="font-semibold">{several ? `Program: ${program.name}` : "More teams"}</h2>
      {added && <p className="rounded-lg bg-ok-bg px-3 py-2 text-sm">Team added. You&apos;re its head coach: add its coaches below, then tick its players on the Roster.</p>}
      {several ? (
        <>
          <ul className="flex flex-wrap gap-2">
            {program.teams.map((t) => (
              <li key={t.id}>
                {t.id === teamId ? (
                  <span className="btn btn-primary pointer-events-none">{t.name}</span>
                ) : mine.has(t.id) ? (
                  <Link href={`/t/${t.id}/settings`} className="btn btn-ghost">
                    {t.name}
                  </Link>
                ) : (
                  <span className="btn btn-ghost pointer-events-none opacity-60" title="You don't coach this team">
                    {t.name}
                  </span>
                )}
              </li>
            ))}
          </ul>
          <p className="text-sm text-muted">One roster for the program: on the Roster, tick which teams each player is on. Each team keeps its own coaches, playbook, install and messages.</p>
          <form action={renameProgramAction.bind(null, teamId)} className="flex flex-wrap items-end gap-2">
            <div className="min-w-48 flex-1">
              <label className="label" htmlFor="programName">
                Program name
              </label>
              <input id="programName" name="name" defaultValue={program.name} maxLength={80} className="input" />
            </div>
            <button className="btn btn-ghost">Rename</button>
          </form>
        </>
      ) : (
        <p className="text-sm text-muted">A school with Varsity, JV or Freshman teams runs them as one program, named &ldquo;{program.name}&rdquo;: one roster with a tick per team, and each team with its own coaches, playbook and install. Rename this team (Varsity, say) as you add the next one. The new team starts with this team&apos;s terminology, formations, route tree and settings, not its plays.</p>
      )}
      <form action={addProgramTeamAction.bind(null, teamId)} className="flex flex-wrap items-end gap-2">
        {!several && (
          <div className="min-w-48 flex-1">
            <label className="label" htmlFor="thisName">
              This team becomes
            </label>
            <input id="thisName" name="thisName" maxLength={60} className="input" defaultValue={program.teams.find((t) => t.id === teamId)?.name} placeholder="Varsity" />
          </div>
        )}
        <div className="min-w-48 flex-1">
          <label className="label" htmlFor="newTeam">
            Add a team
          </label>
          <input id="newTeam" name="name" maxLength={60} className="input" placeholder="JV, Freshman Blue…" required />
        </div>
        <button className="btn btn-primary">Add team</button>
      </form>
    </section>
  );
}
