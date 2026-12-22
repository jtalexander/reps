import Link from "next/link";
import { notFound } from "next/navigation";
import type { Facet } from "@/domain/facets";
import { cleanSheet } from "@/domain/play-sheet";
import { getCallSystem } from "@/server/call-system";
import { getPlan } from "@/server/game-plans";
import { playbookPlays } from "@/server/playbook";
import { requireCoach } from "@/server/teams";
import { getAccess } from "@/shared/access/server";
import { SheetBuilder } from "./sheet-client";

export const metadata = { title: "Play sheet" };

/**
 * The game-day play sheet for one game plan: the plan's plays in the coach's
 * own sections and order. Reps lays it out from any grouping to start; the
 * wristband and the printed call sheet follow it.
 */
export default async function PlaySheetPage({ searchParams, params }: PageProps<"/t/[teamId]/gameplan/sheet">) {
  const { teamId } = await params;
  const sp = await searchParams;
  await requireCoach(teamId);
  const plan = typeof sp.plan === "string" ? await getPlan(teamId, sp.plan) : null;
  if (!plan) notFound();
  const access = await getAccess(teamId);
  const byId = new Map((await playbookPlays(teamId)).map((r) => [r.id, r]));
  // the plan's plays Reps can show, in the plan's order
  const plays = plan.playIds.flatMap((id) => {
    const r = byId.get(id);
    if (!r) return [];
    const tags = (["formation", "concept", "type", "yards", "field", "good_vs"] as Facet[])
      .flatMap((f) => (r.facets[f] ?? []).map((v) => v.label))
      .filter((x, i, a) => a.indexOf(x) === i)
      .join(" · ");
    return [{ id: r.id, name: r.name, tags, approved: r.approved, defense: r.facets.side?.[0]?.value === "defense", facets: r.facets }];
  });
  const sheet = cleanSheet(
    plan.sheet,
    plays.map((p) => p.id),
  );

  return (
    <div className="flex flex-col gap-4">
      <div>
        <Link href={`/t/${teamId}/gameplan?plan=${plan.id}`} className="text-sm text-muted underline">
          Back to the game plan
        </Link>
        <h1 className="text-4xl">Play sheet · vs {plan.opponent}</h1>
        <p className="text-sm text-muted">
          Your call sheet for game day, built your way: sections you name, plays in the order you want to read them. The wristband for this game is made from this sheet.
        </p>
      </div>
      {plays.length === 0 ? (
        <p className="card p-4 text-sm text-muted">
          This plan has no plays yet.{" "}
          <Link href={`/t/${teamId}/gameplan?plan=${plan.id}`} className="underline">
            Add plays to the plan
          </Link>
          , then build the sheet.
        </p>
      ) : (
        <SheetBuilder teamId={teamId} planId={plan.id} canPrint={access.can("playbook.print")} canEdit={access.can("playbook.edit")} initial={sheet} plays={plays} layout={(await getCallSystem(teamId))?.sheet ?? null} />
      )}
    </div>
  );
}
