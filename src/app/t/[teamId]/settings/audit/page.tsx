import Link from "next/link";
import { auditLabel, listAudit } from "@/shared/access/audit";
import { getAccess } from "@/shared/access/server";

export const metadata = { title: "Who did what" };

const when = (d: Date) => d.toLocaleString("en-US", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" });

/** The particulars of one entry, as short plain text. Ids are left out: they mean nothing to a reader. */
function particulars(detail: Record<string, unknown>): string {
  return Object.entries(detail)
    .filter(([k, v]) => !/Id$/.test(k) && v !== null && v !== "" && typeof v !== "object")
    .map(([k, v]) => `${k.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase()}: ${v === true ? "yes" : v === false ? "no" : String(v)}`)
    .join(" · ");
}

/** The team's audit log: every change to access, roster, schedule, scout and playbook, newest first. Nothing here can be edited or removed. */
export default async function Audit({ params }: PageProps<"/t/[teamId]/settings/audit">) {
  const { teamId } = await params;
  const access = await getAccess(teamId);
  const rows = access.can("team.manage") ? await listAudit(teamId, 300) : [];
  return (
    <div className="flex flex-col gap-5">
      <div>
        <Link href={`/t/${teamId}/settings/access`} className="text-sm text-muted underline">
          Coaches and roles
        </Link>
        <h1 className="text-4xl">Who did what</h1>
        <p className="max-w-prose text-sm text-muted">A record of changes on this team: who, what and when. It can&rsquo;t be edited or deleted. The newest 300 are shown.</p>
      </div>
      {!access.can("team.manage") ? (
        <p className="card p-4 text-sm text-muted">Only the head coach or an admin can read this.</p>
      ) : rows.length === 0 ? (
        <p className="card p-4 text-sm text-muted">Nothing recorded yet.</p>
      ) : (
        <div className="card overflow-x-auto p-2">
          <table className="w-full min-w-[36rem] text-left text-sm">
            <thead className="text-muted">
              <tr>
                <th className="px-2 py-1 font-normal">When</th>
                <th className="px-2 py-1 font-normal">Who</th>
                <th className="px-2 py-1 font-normal">What</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className="border-t border-line align-top">
                  <td className="px-2 py-1.5 whitespace-nowrap tabular-nums text-muted">{when(r.createdAt)}</td>
                  <td className="px-2 py-1.5 whitespace-nowrap">{r.actorName}</td>
                  <td className="px-2 py-1.5">
                    {auditLabel(r.action)}
                    {particulars(r.detail) && <span className="block text-xs text-muted">{particulars(r.detail)}</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
