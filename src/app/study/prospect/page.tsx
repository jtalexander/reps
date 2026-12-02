import Link from "next/link";
import { redirect } from "next/navigation";
import { Usage } from "@/app/study/usage";
import { hasProduct } from "@/shared/access/server";
import { requirePlayer } from "@/shared/teams";
import { CATEGORIES, CATEGORY_LABEL } from "@/prospect/metrics";
import { GROUPS, GROUP_FIELD, GROUP_LABEL, currentConsent, isPublic } from "@/prospect/publish";
import { listCamps } from "@/prospect/server/extras";
import { ensureProfile, getSettings, listConsents } from "@/prospect/server/profiles";
import { listPlans, listWorkouts, metricSeries } from "@/prospect/server/training";
import { CampList } from "@/prospect/ui/camps";
import { ProgressList } from "@/prospect/ui/progress";
import { PlanCard, WorkoutList } from "@/prospect/ui/workouts";

export const metadata = { title: "My development" };

/** The player's own plan, workouts, progress and camps, built for a phone. */
export default async function MyProspect({ searchParams }: PageProps<"/study/prospect">) {
  const me = await requirePlayer();
  const teamId = me.team.id;
  if (!(await hasProduct(teamId, "prospect"))) redirect("/study");
  const { logged } = await searchParams;
  const playerId = me.player.id;
  const [plans, workouts, series, camps, profile, settings, consents] = await Promise.all([
    listPlans(teamId, playerId),
    listWorkouts(teamId, playerId, { limit: 8 }),
    metricSeries(teamId, playerId),
    listCamps(teamId, new Date().toISOString().slice(0, 10)),
    ensureProfile(teamId, playerId),
    getSettings(teamId),
    listConsents(teamId, playerId),
  ]);
  const active = plans.filter((p) => p.active);
  const live = profile ? isPublic({ state: profile, consent: currentConsent(consents), publicOn: settings.publicOn, playerActive: true }) : false;
  return (
    <main className="mx-auto flex w-full max-w-xl flex-1 lg:max-w-4xl lg:px-8 flex-col gap-8 px-4 py-6">
      <Usage kind="prospect" />
      <div>
        <Link href="/study" className="text-sm text-muted underline">
          Study
        </Link>
        <p className="eyebrow mt-2">{me.team.name}</p>
        <h1 className="mt-1 text-4xl">My development</h1>
      </div>
      {logged && <p className="rounded-lg bg-ok-bg px-3 py-2 text-sm text-ok">Workout saved. Nice work.</p>}

      <section className="flex flex-col gap-3">
        <h2 className="text-2xl">Log a workout</h2>
        <div className="grid grid-cols-2 gap-2">
          {CATEGORIES.map((c) => (
            <Link key={c} href={`/study/prospect/log?kind=${c}`} className="btn btn-accent min-h-14 text-base">
              {CATEGORY_LABEL[c]}
            </Link>
          ))}
        </div>
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-2xl">My plan</h2>
        {active.length === 0 ? <p className="card p-4 text-sm text-muted">Your coaches haven&rsquo;t written a plan for you yet. You can still log workouts.</p> : active.map((p) => <PlanCard key={p.id} plan={p} />)}
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-2xl">My progress</h2>
        <ProgressList series={series} empty="Log a workout with a number (a lift, a 40 time) and your progress shows up here." />
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-2xl">Recent workouts</h2>
        <WorkoutList workouts={workouts} empty="No workouts yet." />
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-2xl">Camps</h2>
        <CampList camps={camps} empty="Your coaches haven't listed any upcoming camps." />
      </section>

      <section className="card flex flex-col gap-2 p-4 text-sm">
        <h2 className="text-2xl">My recruiting profile</h2>
        {live && profile ? (
          <>
            <p>
              Your profile is public. Recruiters can see your name, position, class, height and weight
              {GROUPS.filter((g) => profile[GROUP_FIELD[g]]).map((g) => `, ${GROUP_LABEL[g].toLowerCase()}`)}.
            </p>
            <Link href={`/p/${settings.slug}/${profile.token}`} className="btn btn-ghost self-start">
              See my profile
            </Link>
          </>
        ) : (
          <p className="text-muted">Your profile isn&rsquo;t public. Your coaches publish it, and only after your parent or guardian agrees.</p>
        )}
        <p className="text-muted">Numbers you log yourself are marked &ldquo;self-reported&rdquo;. A trainer your coaches trust can verify them.</p>
      </section>
    </main>
  );
}
