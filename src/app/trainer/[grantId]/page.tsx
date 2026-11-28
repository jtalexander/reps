import Link from "next/link";
import { redirect } from "next/navigation";
import { hasProduct } from "@/shared/access/server";
import { requireUser } from "@/shared/teams";
import { cleanScopes } from "@/prospect/grants";
import { category } from "@/prospect/forms";
import { CATEGORY_LABEL } from "@/prospect/metrics";
import { listMetrics } from "@/prospect/server/profiles";
import { trainerGrant, trainerMay } from "@/prospect/server/trainers";
import { listPlans, listWorkouts, metricSeries } from "@/prospect/server/training";
import { ProgressList } from "@/prospect/ui/progress";
import { PlanCard, WorkoutForm, WorkoutList } from "@/prospect/ui/workouts";
import { trainerLogAction, verifyResultAction } from "../actions";

export const metadata = { title: "Player" };

/**
 * One player as their trainer sees them: plans, numbers and workouts in the
 * kinds of data the grant names (strength, speed or both). Everything loaded
 * here is filtered to those kinds before it reaches the page.
 */
export default async function TrainerPlayer({ params, searchParams }: PageProps<"/trainer/[grantId]">) {
  const { grantId } = await params;
  const { kind: rawKind, e, logged } = await searchParams;
  const user = await requireUser(`/trainer/${grantId}`);
  const found = await trainerGrant(grantId, user.id);
  if (!found || !(await hasProduct(found.grant.teamId, "prospect"))) redirect("/trainer");
  const { grant, playerName, teamName } = found;
  const scopes = cleanScopes(grant.scopes);
  const { teamId, playerId } = grant;
  const [plans, workouts, series, metrics] = await Promise.all([listPlans(teamId, playerId, scopes), listWorkouts(teamId, playerId, { kinds: scopes, limit: 20 }), metricSeries(teamId, playerId, scopes), listMetrics(teamId)]);
  const kind = scopes.includes(category(rawKind)) ? category(rawKind) : scopes[0]!;
  const canLog = trainerMay(grant, user.id, "log", kind);
  return (
    <main className="mx-auto flex w-full max-w-xl flex-1 flex-col gap-8 px-4 py-6">
      <div>
        <Link href="/trainer" className="text-sm text-muted underline">
          Players you train
        </Link>
        <p className="eyebrow mt-2">{teamName}</p>
        <h1 className="mt-1 text-4xl">{playerName}</h1>
        <p className="text-sm text-muted">
          You can see {scopes.map((s) => CATEGORY_LABEL[s].toLowerCase()).join(" and ")} data{grant.canLog ? ", log workouts" : ""}
          {grant.canVerify ? " and verify numbers" : ""}
          {grant.expiresOn ? ` until ${grant.expiresOn}` : ""}.
        </p>
      </div>
      {logged && <p className="rounded-lg bg-ok-bg px-3 py-2 text-sm text-ok">Workout saved.</p>}

      <section className="flex flex-col gap-3">
        <h2 className="text-2xl">Plans from the coaching staff</h2>
        {plans.length === 0 ? <p className="card p-4 text-sm text-muted">No plan in the data shared with you.</p> : plans.filter((p) => p.active).map((p) => <PlanCard key={p.id} plan={p} />)}
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-2xl">Progress</h2>
        <ProgressList series={series} empty="No numbers yet." />
      </section>

      <section id="workouts" className="flex scroll-mt-4 flex-col gap-3">
        <h2 className="text-2xl">Workouts</h2>
        {grant.canVerify && <p className="text-sm text-muted">Verify a number only if you measured it yourself. Your name and today&rsquo;s date go on it, and it may appear on the player&rsquo;s public profile.</p>}
        <WorkoutList
          workouts={workouts}
          empty="No workouts yet."
          resultAction={(w, r) =>
            r.value !== null && !r.verifiedAt && trainerMay(grant, user.id, "verify", w.kind) ? (
              <form action={verifyResultAction.bind(null, grantId, r.id)}>
                <button className="rounded border border-line px-2 py-1 text-xs font-semibold hover:border-brand">Verify</button>
              </form>
            ) : null
          }
        />
      </section>

      {grant.canLog && (
        <section id="log" className="flex scroll-mt-4 flex-col gap-3">
          <h2 className="text-2xl">Log a workout</h2>
          {scopes.length > 1 && (
            <div className="flex gap-2">
              {scopes.map((s) => (
                <Link key={s} href={`/trainer/${grantId}?kind=${s}#log`} aria-current={s === kind ? "true" : undefined} className={`btn ${s === kind ? "btn-primary" : "btn-ghost"}`}>
                  {CATEGORY_LABEL[s]}
                </Link>
              ))}
            </div>
          )}
          {typeof e === "string" && e && <p className="rounded-lg bg-bad-bg px-3 py-2 text-sm text-bad">{e}</p>}
          {canLog && (
            <WorkoutForm action={trainerLogAction.bind(null, grantId)} kind={kind} metrics={metrics} plans={plans}>
              {trainerMay(grant, user.id, "verify", kind) && (
                <label className="card flex items-start gap-3 p-3 text-sm">
                  <input type="checkbox" name="measured" className="mt-0.5 size-5" />
                  <span>
                    <b>I measured these numbers myself</b>
                    <span className="block text-muted">They&rsquo;ll be marked verified by {grant.trainerName}.</span>
                  </span>
                </label>
              )}
            </WorkoutForm>
          )}
        </section>
      )}
    </main>
  );
}
