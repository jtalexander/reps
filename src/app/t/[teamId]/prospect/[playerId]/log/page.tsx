import Link from "next/link";
import { notFound } from "next/navigation";
import { requireProduct } from "@/shared/access/server";
import { category } from "@/prospect/forms";
import { CATEGORY_LABEL } from "@/prospect/metrics";
import { listMetrics, listProfiles } from "@/prospect/server/profiles";
import { listPlans } from "@/prospect/server/training";
import { WorkoutForm } from "@/prospect/ui/workouts";
import { logWorkoutAction } from "../../actions";

export const metadata = { title: "Log a workout" };

/** Staff log a workout for a player (a testing day, or a session the coach ran). */
export default async function StaffLog({ params, searchParams }: PageProps<"/t/[teamId]/prospect/[playerId]/log">) {
  const { teamId, playerId } = await params;
  const { kind: rawKind, e } = await searchParams;
  await requireProduct(teamId, "prospect");
  const row = (await listProfiles(teamId)).find((r) => r.player.id === playerId);
  if (!row) notFound();
  const kind = category(rawKind);
  const [metrics, plans] = await Promise.all([listMetrics(teamId), listPlans(teamId, playerId)]);
  return (
    <div className="mx-auto flex w-full max-w-xl flex-col gap-4">
      <Link href={`/t/${teamId}/prospect/${playerId}#workouts`} className="text-sm text-muted underline">
        {row.profile?.displayName || row.player.name}
      </Link>
      <h1 className="text-4xl">Log {CATEGORY_LABEL[kind].toLowerCase()}</h1>
      <p className="text-sm text-muted">Numbers you enter are shown as reported by staff.</p>
      {typeof e === "string" && e && <p className="rounded-lg bg-bad-bg px-3 py-2 text-sm text-bad">{e}</p>}
      <WorkoutForm action={logWorkoutAction.bind(null, teamId, playerId)} kind={kind} metrics={metrics} plans={plans} />
    </div>
  );
}
