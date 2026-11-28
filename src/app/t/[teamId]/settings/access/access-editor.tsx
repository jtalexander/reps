"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { safeCall } from "@/lib/safe-call";
import { customizable, PERMISSION_INFO, PERMISSIONS, PRODUCT_LABEL, ROLE_HELP, ROLE_LABEL, ROLES, type Permission, type Role } from "@/shared/access/permissions";
import { makeHeadCoachAction, resetRolePermissionsAction, setCoachRoleAction, setRolePermissionAction } from "./actions";

export interface CoachRow {
  userId: string;
  name: string;
  email: string;
  role: Role;
  you: boolean;
}

const GROUPS = ["install", "breakdown", "shared"] as const;
const GROUP_LABEL = { install: PRODUCT_LABEL.install, breakdown: PRODUCT_LABEL.breakdown, shared: "Both apps" };

/** Each coach's role, and a grid of what each role may do. Changes save as they are made. */
export function AccessEditor({ teamId, coaches, allowed, changed, headCoach }: { teamId: string; coaches: CoachRow[]; allowed: Record<Role, Permission[]>; changed: boolean; headCoach: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const run = async (fn: () => Promise<{ ok: true } | { ok: false; error: string }>) => {
    setBusy(true);
    setMsg(null);
    const r = await safeCall(fn, "Saving");
    setBusy(false);
    if (!r.ok) return setMsg(r.error);
    router.refresh();
  };
  return (
    <div className="flex flex-col gap-6">
      <section className="card flex flex-col gap-3 p-4">
        <h2 className="text-2xl">Coaches</h2>
        <ul className="flex flex-col text-sm">
          {coaches.map((c) => (
            <li key={c.userId} className="flex flex-wrap items-center justify-between gap-2 border-t border-line py-2 first:border-t-0">
              <span>
                <b>{c.name}</b> <span className="text-muted">{c.email}</span>
                {c.you && <span className="text-xs text-muted"> · you</span>}
              </span>
              {c.role === "owner" ? (
                <span className="text-muted">{ROLE_LABEL.owner}</span>
              ) : (
                <span className="flex flex-wrap items-center gap-3">
                  {headCoach && (
                    <button
                      className="text-muted underline"
                      disabled={busy}
                      onClick={() => {
                        if (window.confirm(`Make ${c.name} the head coach? You stay on the team as an admin.`)) void run(() => makeHeadCoachAction(teamId, c.userId));
                      }}
                    >
                      Make head coach
                    </button>
                  )}
                  <select className="input w-auto py-2" value={c.role} disabled={busy} aria-label={`${c.name}'s role`} onChange={(e) => run(() => setCoachRoleAction(teamId, c.userId, e.target.value))}>
                    {ROLES.filter((r) => r !== "owner").map((r) => (
                      <option key={r} value={r}>
                        {ROLE_LABEL[r]}
                      </option>
                    ))}
                  </select>
                </span>
              )}
            </li>
          ))}
        </ul>
        <ul className="flex flex-col gap-1 text-sm text-muted">
          {ROLES.map((r) => (
            <li key={r}>
              <b className="text-ink">{ROLE_LABEL[r]}:</b> {ROLE_HELP[r]}
            </li>
          ))}
        </ul>
      </section>

      <section className="card flex flex-col gap-3 p-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-2xl">What each role can do</h2>
          {changed && (
            <button className="text-sm underline" disabled={busy} onClick={() => run(() => resetRolePermissionsAction(teamId))}>
              Back to the standard
            </button>
          )}
        </div>
        <p className="max-w-prose text-sm text-muted">Every coach can see everything in the apps your school has. These boxes are about changing things and printing. Tick or untick to fit your staff; it saves as you go.</p>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[40rem] text-left text-sm">
            <thead className="text-muted">
              <tr>
                <th className="py-1 font-normal"></th>
                {ROLES.map((r) => (
                  <th key={r} className="px-2 py-1 text-center font-normal">
                    {ROLE_LABEL[r]}
                  </th>
                ))}
              </tr>
            </thead>
            {GROUPS.map((g) => (
              <tbody key={g}>
                <tr>
                  <th colSpan={ROLES.length + 1} className="pt-3 pb-1 text-xs tracking-widest text-brand uppercase">
                    {GROUP_LABEL[g]}
                  </th>
                </tr>
                {PERMISSIONS.filter((p) => PERMISSION_INFO[p].product === g).map((p) => (
                  <tr key={p} className="border-t border-line">
                    <td className="py-1.5 pr-2">{PERMISSION_INFO[p].label}</td>
                    {ROLES.map((r) => (
                      <td key={r} className="px-2 py-1.5 text-center">
                        <input
                          type="checkbox"
                          aria-label={`${ROLE_LABEL[r]}: ${PERMISSION_INFO[p].label}`}
                          checked={allowed[r].includes(p)}
                          disabled={busy || !customizable(r, p)}
                          onChange={(e) => {
                            const on = e.target.checked;
                            void run(() => setRolePermissionAction(teamId, r, p, on));
                          }}
                        />
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            ))}
          </table>
        </div>
        <p className="text-sm text-muted">Players are not on this grid. They only see what a coach sends them, they can&rsquo;t break down film, and they can&rsquo;t print.</p>
        {msg && (
          <p role="status" className="text-sm text-bad">
            {msg}
          </p>
        )}
      </section>
    </div>
  );
}
