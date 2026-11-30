import Link from "next/link";
import { redirect } from "next/navigation";
import { Usage } from "@/app/study/usage";
import { hasProduct } from "@/shared/access/server";
import { requirePlayer } from "@/shared/teams";
import { category } from "@/prospect/forms";
import { CATEGORY_LABEL } from "@/prospect/metrics";
import { listMetrics } from "@/prospect/server/profiles";
import { listPlans } from "@/prospect/server/training";
import { WorkoutForm } from "@/prospect/ui/workouts";
import { logOwnWorkoutAction } from "../actions";

export const metadata = { title: "Log a workout" };

export default async function LogWorkout({ searchParams }: PageProps<"/study/prospect/log">) {
  const me = await requirePlayer();
  if (!(await hasProduct(me.team.id, "prospect"))) redirect("/study");
  const { kind: rawKind, e } = await searchParams;
  const kind = category(rawKind);
  const [metrics, plans] = await Promise.all([listMetrics(me.team.id), listPlans(me.team.id, me.player.id)]);
  return (
    <main className="mx-auto flex w-full max-w-xl flex-1 lg:max-w-4xl lg:px-8 flex-col gap-4 px-4 py-6">
      <Usage kind="prospect" refId="log" />
      <Link href="/study/prospect" className="text-sm text-muted underline">
        My development
      </Link>
      <h1 className="text-4xl">{CATEGORY_LABEL[kind]} workout</h1>
      {typeof e === "string" && e && <p className="rounded-lg bg-bad-bg px-3 py-2 text-sm text-bad">{e}</p>}
      <WorkoutForm action={logOwnWorkoutAction} kind={kind} metrics={metrics} plans={plans} />
    </main>
  );
}
