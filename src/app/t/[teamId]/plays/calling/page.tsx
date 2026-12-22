import Link from "next/link";
import { hasApiKey } from "@/ingest/extract";
import { getCallSystem } from "@/server/call-system";
import { requireCoach } from "@/server/teams";
import { getWristband } from "@/server/wristband";
import { getAccess } from "@/shared/access/server";
import { aiBlockedReason } from "@/teach/usage";
import { DescribeSystem } from "./calling-client";

export const metadata = { title: "How you call it" };

/**
 * The coach describes, in his own words, how his team calls plays, lays out
 * its play sheet and uses its wristband; Reps sets that up and shows it on
 * his plays before saving. Reps changes settings here, never a play.
 */
export default async function CallingPage({ params, searchParams }: PageProps<"/t/[teamId]/plays/calling">) {
  const { teamId } = await params;
  const sp = await searchParams;
  await requireCoach(teamId);
  const [access, system, w, blocked] = await Promise.all([getAccess(teamId), getCallSystem(teamId), getWristband(teamId), aiBlockedReason(teamId)]);
  const plan = typeof sp.plan === "string" ? sp.plan : null;
  const off = !hasApiKey() ? "Reps can't read descriptions on this server yet." : blocked;

  return (
    <div className="flex flex-col gap-4">
      <div>
        <Link href={plan ? `/t/${teamId}/gameplan/sheet?plan=${plan}` : `/t/${teamId}/plays/wristband`} className="text-sm text-muted underline">
          {plan ? "Back to the play sheet" : "Back to the wristband"}
        </Link>
        <h1 className="text-4xl">How you call it</h1>
        <p className="text-sm text-muted">
          Every staff calls plays and builds a call sheet its own way. Say how you do it, in your own words, and Reps sets up your calls, your play sheet&apos;s layout and your wristband to match. Reps only changes settings: it never
          writes or changes a play. You see it on your own plays before anything is saved.
        </p>
      </div>
      <DescribeSystem
        teamId={teamId}
        canEdit={access.can("playbook.edit")}
        off={off}
        saved={system}
        bands={w.bands.map((b) => ({ id: b.id, name: b.name }))}
        startBand={w.teachBand && w.bands.some((b) => b.id === w.teachBand) ? w.teachBand : (w.bands[0]?.id ?? "main")}
        planId={plan}
      />
    </div>
  );
}
