import Link from "next/link";
import { listCoaches } from "@/server/coaches";
import { asRole, permissionsFor, PRODUCT_LABEL, ROLES, type Permission, type Role } from "@/shared/access/permissions";
import { getAccess, mayDecide, pendingHeadCoachChange, roleOverrides } from "@/shared/access/server";
import { AccessEditor } from "./access-editor";

export const metadata = { title: "Coaches and roles" };

/** Who is on the staff, what role each has, and what each role may do. The head coach and admins can change it. */
export default async function Access({ params }: PageProps<"/t/[teamId]/settings/access">) {
  const { teamId } = await params;
  const access = await getAccess(teamId);
  const [coaches, overrides, change] = await Promise.all([listCoaches(teamId), roleOverrides(teamId), pendingHeadCoachChange(teamId)]);
  const who = (id: string) => coaches.find((c) => c.userId === id)?.name ?? "a coach";
  const pending = change ? { id: change.id, to: who(change.toUserId), askedBy: who(change.requestedBy), yours: change.requestedBy === access.user.id, canDecide: mayDecide(change, access.user.id, access.role) } : null;
  const allowed = Object.fromEntries(ROLES.map((r) => [r, permissionsFor(r, overrides)])) as Record<Role, Permission[]>;
  const has = (["install", "breakdown"] as const).filter((p) => access.products[p]).map((p) => PRODUCT_LABEL[p]);
  return (
    <div className="flex flex-col gap-5">
      <div>
        <Link href={`/t/${teamId}/settings`} className="text-sm text-muted underline">
          Settings
        </Link>
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h1 className="text-4xl">Coaches and roles</h1>
          {access.can("team.manage") && (
            <Link href={`/t/${teamId}/settings/audit`} className="text-sm underline">
              Who did what
            </Link>
          )}
        </div>
        <p className="max-w-prose text-sm text-muted">
          Your school has RepWon {has.join(" and ") || "no apps yet"}. Roles come ready to use; change them only if your staff works differently.
        </p>
      </div>
      {access.can("team.manage") ? (
        <AccessEditor teamId={teamId} coaches={coaches.map((c) => ({ userId: c.userId, name: c.name, email: c.email, role: asRole(c.role), you: c.userId === access.user.id }))} allowed={allowed} changed={Object.keys(overrides).length > 0} headCoach={access.role === "owner"} pending={pending} />
      ) : (
        <p className="card p-4 text-sm text-muted">Only the head coach or an admin can change roles. Yours is set by them.</p>
      )}
    </div>
  );
}
