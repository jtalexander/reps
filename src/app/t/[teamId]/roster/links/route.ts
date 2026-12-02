/**
 * Invite links as a spreadsheet (CSV): name, number, grade, teams, parent email,
 * link and when it expires, for every player on the roster's current search and filters who
 * has a live link and no account yet. For sending 150 links through the school's
 * own texting or email tool. Only coaches who manage the roster; every download
 * is logged. Nothing new is stored.
 */
import { requestOrigin } from "@/lib/origin";
import { NotAllowed, requirePermission } from "@/shared/access/server";
import { rosterAccounts } from "@/shared/accounts/server";
import { liveInvites } from "@/shared/roster/invites";
import { programOf, programSpots } from "@/shared/roster/program";
import { csvCell, filterRoster, gradeLabel, gradeOf, type AccountStatus } from "@/shared/roster/rules";
import { listRoster } from "@/shared/roster/server";

export async function GET(req: Request, ctx: RouteContext<"/t/[teamId]/roster/links">) {
  const { teamId } = await ctx.params;
  const sp = new URL(req.url).searchParams;
  const filter = { q: sp.get("q") ?? "", grade: sp.get("grade") ?? "", position: sp.get("pos") ?? "", status: "invited" as const, also: sp.get("also") ?? "", parent: sp.get("parent") ?? "" };
  let team: { name: string };
  try {
    ({ team } = await requirePermission(teamId, "roster.manage", "roster.links_downloaded", { q: filter.q, grade: filter.grade, pos: filter.position, also: filter.also }));
  } catch (err) {
    if (err instanceof NotAllowed) return new Response(err.message, { status: 403 });
    throw err;
  }
  const today = new Date();
  const [list, accounts, invites, origin, program] = await Promise.all([listRoster(teamId), rosterAccounts(teamId), liveInvites(teamId), requestOrigin(), programOf(teamId)]);
  const others = program && program.teams.length > 1 ? program.teams.filter((t) => t.id !== teamId) : [];
  const onTeams = new Map<string, Set<string>>();
  if (others.length) for (const s of await programSpots(teamId)) if (s.active && s.teamId !== teamId) onTeams.set(s.personId, (onTeams.get(s.personId) ?? new Set()).add(s.teamId));
  const status = (p: (typeof list)[number]): AccountStatus => (accounts.has(p.id) ? "account" : invites.has(p.id) ? "invited" : "not_invited");
  const rows = filterRoster(list, filter, { today, status, teamsOf: (p) => onTeams.get(p.personId) });

  const day = (d: Date) => d.toISOString().slice(0, 10);
  const lines = [["Name", "Number", "Grade", "Teams", "Parent email", "Invite link", "Link works until"].join(",")];
  for (const p of rows) {
    const inv = invites.get(p.id)!;
    const teams = [team.name, ...others.filter((t) => onTeams.get(p.personId)?.has(t.id)).map((t) => t.name)].join(" + ");
    lines.push([p.name, p.jersey ?? "", gradeLabel(gradeOf(p.classYear, today)), teams, p.guardianEmail ?? "", `${origin ?? ""}/i/${inv.code}`, day(inv.expiresAt)].map(csvCell).join(","));
  }
  const name = `${team.name.replace(/[^\w -]+/g, "").trim() || "team"} invite links ${day(today)}.csv`;
  return new Response(lines.join("\r\n") + "\r\n", {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="${name}"`,
      "cache-control": "no-store",
    },
  });
}
