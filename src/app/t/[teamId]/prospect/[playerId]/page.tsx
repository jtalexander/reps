import Link from "next/link";
import { notFound } from "next/navigation";
import { appBaseUrl } from "@/lib/auth";
import { emailConfigured } from "@/lib/email";
import { requireProduct } from "@/shared/access/server";
import { rosterAccounts } from "@/shared/accounts/server";
import { knowledgeGrades } from "@/shared/grades/server";
import { grantState } from "@/prospect/grants";
import { CATEGORIES, CATEGORY_LABEL } from "@/prospect/metrics";
import { GROUPS, GROUP_FIELD, GROUP_LABEL, MIN_GRADED, consentValid, currentConsent, grade, isPublic } from "@/prospect/publish";
import { listHighlights } from "@/prospect/server/extras";
import { ensureProfile, getSettings, listConsents, listMetrics, listProfiles } from "@/prospect/server/profiles";
import { listGrants, today } from "@/prospect/server/trainers";
import { listPlans, listWorkouts, metricSeries } from "@/prospect/server/training";
import { ProgressList } from "@/prospect/ui/progress";
import { PlanCard, WorkoutList } from "@/prospect/ui/workouts";
import {
  addHighlightAction,
  createGrantAction,
  createPlanAction,
  deletePlanAction,
  deleteWorkoutAction,
  recordConsentAction,
  removeHighlightAction,
  requestConsentAction,
  revokeConsentAction,
  revokeGrantAction,
  saveProfileAction,
  setGroupAction,
  setPlanActiveAction,
  setPublishedAction,
  setPublishedMetricsAction,
} from "../actions";

export const metadata = { title: "Player" };

const when = (d: Date | null) => (d ? d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : "");

/** One player: their profile, what is public, their plans and workouts, who else may see their numbers. */
export default async function ProspectPlayer({ params, searchParams }: PageProps<"/t/[teamId]/prospect/[playerId]">) {
  const { teamId, playerId } = await params;
  const { e } = await searchParams;
  const access = await requireProduct(teamId, "prospect");
  const profile = await ensureProfile(teamId, playerId);
  const row = (await listProfiles(teamId)).find((r) => r.player.id === playerId);
  if (!profile || !row) notFound();
  const { player } = row;
  const [settings, metrics, consents, plans, workouts, series, grants, highlights, grades, accounts] = await Promise.all([
    getSettings(teamId),
    listMetrics(teamId),
    listConsents(teamId, playerId),
    listPlans(teamId, playerId),
    listWorkouts(teamId, playerId, { limit: 12 }),
    metricSeries(teamId, playerId),
    listGrants(teamId, playerId),
    listHighlights(teamId, playerId),
    knowledgeGrades(teamId, playerId),
    rosterAccounts(teamId),
  ]);
  const mayEdit = access.can("prospect.edit");
  const mayPublish = access.can("prospect.publish");
  const consent = currentConsent(consents);
  const pending = consents.filter((c) => c.method === "guardian_link" && !c.grantedAt && !c.revokedAt);
  const live = isPublic({ state: profile, consent, publicOn: settings.publicOn, playerActive: true });
  const base = appBaseUrl();
  const guardianOnFile = Boolean(accounts.get(playerId)?.guardianEmail);
  const withNumbers = new Set(series.map((s) => s.metricId));
  const day = today();
  const [playbook, concepts] = [grade(grades.playbook), grade(grades.concepts)];
  const feet = profile.heightIn ? Math.floor(profile.heightIn / 12) : "";
  const inches = profile.heightIn ? profile.heightIn % 12 : "";

  return (
    <div className="flex flex-col gap-8">
      <div>
        <Link href={`/t/${teamId}/prospect`} className="text-sm text-muted underline">
          All players
        </Link>
        <h1 className="mt-1 text-4xl">
          {profile.displayName || player.name} {player.jersey && <span className="text-muted">#{player.jersey}</span>}
        </h1>
        <p className="text-sm text-muted">
          {player.positions.join(" / ") || "No position"} · {live ? <b className="text-ok">Profile is public</b> : "Profile is not public"}
        </p>
        <nav aria-label="On this page" className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-sm">
          {[
            ["basics", "Basics"],
            ["public", "Consent and publishing"],
            ["plans", "Plans"],
            ["workouts", "Workouts"],
            ["trainers", "Trainers"],
            ["knowledge", "Football knowledge"],
            ["highlights", "Highlights"],
          ].map(([id, label]) => (
            <a key={id} href={`#${id}`} className="text-muted underline">
              {label}
            </a>
          ))}
        </nav>
      </div>
      {typeof e === "string" && e && (
        <p role="alert" className="rounded-lg bg-bad-bg px-3 py-2 text-sm text-bad">
          {e}
        </p>
      )}

      {/* ---------- basics ---------- */}
      <section id="basics" className="scroll-mt-32">
        <h2 className="mb-2 text-2xl">Basics</h2>
        <form action={saveProfileAction.bind(null, teamId, playerId)} className="card p-4">
          <fieldset disabled={!mayEdit} className="grid gap-3 sm:grid-cols-2">
            <label className="flex flex-col gap-1 sm:col-span-2">
              <span className="label">Name on the profile</span>
              <input name="displayName" defaultValue={profile.displayName} maxLength={60} className="input" placeholder={player.name} />
              <span className="text-xs text-muted">
                The roster keeps &ldquo;{player.name}&rdquo;. A full name here is shown to recruiters only once the profile is published.
              </span>
            </label>
            <label className="flex flex-col gap-1">
              <span className="label">Graduation year</span>
              <input name="gradYear" type="number" min={2000} max={2100} defaultValue={profile.gradYear ?? ""} className="input" placeholder="2028" />
            </label>
            <label className="flex flex-col gap-1">
              <span className="label">Weight (lb)</span>
              <input name="weightLb" type="number" min={50} max={500} defaultValue={profile.weightLb ?? ""} className="input" />
            </label>
            <div className="flex flex-col gap-1">
              <span className="label">Height</span>
              <span className="flex items-center gap-2">
                <input name="heightFt" type="number" min={3} max={8} defaultValue={feet} className="input w-20" aria-label="Feet" /> ft
                <input name="heightInch" type="number" min={0} max={11} defaultValue={inches} className="input w-20" aria-label="Inches" /> in
              </span>
            </div>
            <p className="self-end text-sm text-muted">
              Positions and jersey come from the{" "}
              <Link href={`/t/${teamId}/roster`} className="underline">
                Roster
              </Link>
              .
            </p>
            <label className="flex flex-col gap-1 sm:col-span-2">
              <span className="label">A few words from the staff</span>
              <textarea name="bio" defaultValue={profile.bio} rows={3} maxLength={600} className="input py-2" placeholder="Three-year starter, team captain, 3.6 student." />
              <span className="text-xs text-muted">Never put a phone number, email, birthday or address here: this text is public once the profile is.</span>
            </label>
            {mayEdit && <button className="btn btn-primary self-start">Save</button>}
          </fieldset>
        </form>
      </section>

      {/* ---------- consent and publishing ---------- */}
      <section id="public" className="flex scroll-mt-32 flex-col gap-3">
        <h2 className="text-2xl">Consent and publishing</h2>
        <div className="card flex flex-col gap-3 p-4">
          <h3 className="text-lg">1. Parent or guardian consent</h3>
          {consentValid(consent) ? (
            <div className="flex flex-col gap-2 text-sm">
              <p className="rounded-lg bg-ok-bg px-3 py-2 text-ok">
                Consent on file from <b>{consent!.guardianName}</b>, {when(consent!.grantedAt)}. {consent!.method === "guardian_link" ? "Given by the guardian through their link." : `Signed form recorded by ${consent!.requestedByName}.`}
              </p>
              {mayPublish && (
                <form action={revokeConsentAction.bind(null, teamId, playerId)}>
                  <button className="text-muted underline">Withdraw consent (takes the profile down)</button>
                </form>
              )}
            </div>
          ) : (
            <>
              <p className="text-sm text-muted">Nothing about this player can be published until a parent or guardian agrees. Either way, who agreed and when is recorded.</p>
              {pending.map((c) => (
                <div key={c.id} className="border border-line p-3 text-sm">
                  <p>
                    Waiting on the guardian since {when(c.requestedAt)}. {guardianOnFile && emailConfigured() ? "The link was emailed to the address on the player's account. You can also send it yourself:" : "Send them this link yourself:"}
                  </p>
                  <p className="mt-1 font-mono text-xs break-all select-all">{`${base}/consent/${c.token}`}</p>
                </div>
              ))}
              {mayPublish ? (
                <div className="grid gap-3 sm:grid-cols-2">
                  <form action={requestConsentAction.bind(null, teamId, playerId)} className="flex flex-col gap-2 border border-line p-3">
                    <b className="text-sm">Ask the guardian</b>
                    <p className="text-sm text-muted">Makes a private link. The guardian reads what will be published and gives consent themselves.</p>
                    <button className="btn btn-primary mt-auto self-start">{pending.length ? "Make a new link" : "Make the consent link"}</button>
                  </form>
                  <form action={recordConsentAction.bind(null, teamId, playerId)} className="flex flex-col gap-2 border border-line p-3">
                    <b className="text-sm">Record a signed form</b>
                    <input name="guardianName" maxLength={80} className="input" placeholder="Parent or guardian's full name" required aria-label="Parent or guardian's full name" />
                    <label className="flex items-start gap-2 text-sm">
                      <input type="checkbox" name="held" className="mt-0.5 size-4" required />
                      <span>I have this person&rsquo;s signed consent to publish this player&rsquo;s profile.</span>
                    </label>
                    <button className="btn btn-ghost self-start">Record consent</button>
                  </form>
                </div>
              ) : (
                <p className="text-sm text-muted">Your role can&rsquo;t record consent. Ask your head coach or a coordinator.</p>
              )}
            </>
          )}
          {consents.length > 0 && (
            <details className="text-sm">
              <summary className="cursor-pointer text-muted">Consent record ({consents.length})</summary>
              <ul className="mt-2 flex flex-col gap-1 text-muted">
                {consents.map((c) => (
                  <li key={c.id} className="border-t border-line pt-1">
                    {c.method === "guardian_link" ? "Link" : "Signed form"} · asked by {c.requestedByName || "a coach"} {when(c.requestedAt)}
                    {c.grantedAt ? ` · given by ${c.guardianName} ${when(c.grantedAt)}` : " · not answered"}
                    {c.revokedAt ? ` · withdrawn by ${c.revokedBy === "guardian" ? "the guardian" : c.revokedBy} ${when(c.revokedAt)}` : ""}
                  </li>
                ))}
              </ul>
            </details>
          )}
        </div>

        <div className="card flex flex-col gap-3 p-4">
          <h3 className="text-lg">2. What recruiters see</h3>
          <div className="flex flex-wrap items-center justify-between gap-3 border border-line p-3">
            <div className="text-sm">
              <b>The profile itself</b>
              <span className="block text-muted">Name, position, class, height and weight, and the staff&rsquo;s note.</span>
            </div>
            {mayPublish && (
              <form action={setPublishedAction.bind(null, teamId, playerId, !profile.published)}>
                <button className={`btn ${profile.published ? "btn-ghost" : "btn-primary"}`} disabled={!profile.published && !consentValid(consent)}>
                  {profile.published ? "Take it down" : "Publish"}
                </button>
              </form>
            )}
          </div>
          {GROUPS.map((g) => {
            const on = profile[GROUP_FIELD[g]];
            return (
              <div key={g} className="flex flex-wrap items-center justify-between gap-3 border border-line p-3">
                <div className="text-sm">
                  <b>{GROUP_LABEL[g]}</b>
                  <span className="block text-muted">{on ? (profile.published ? "Showing" : "Will show once the profile is published") : "Hidden"}</span>
                </div>
                {mayPublish && (
                  <form action={setGroupAction.bind(null, teamId, playerId, g, !on)}>
                    <button className="btn btn-ghost">{on ? "Hide" : "Show"}</button>
                  </form>
                )}
              </div>
            );
          })}
          <form action={setPublishedMetricsAction.bind(null, teamId, playerId)} className="flex flex-col gap-2 border border-line p-3 text-sm">
            <b>Which numbers show</b>
            <p className="text-muted">Only ticked measurables appear, and only while strength and speed numbers are showing.</p>
            <fieldset disabled={!mayPublish} className="grid gap-1 sm:grid-cols-2">
              {metrics.map((m) => (
                <label key={m.id} className="flex items-center gap-2">
                  <input type="checkbox" name="metricId" value={m.id} defaultChecked={profile.publishedMetricIds.includes(m.id)} className="size-4" />
                  <span className={withNumbers.has(m.id) ? "" : "text-muted"}>
                    {m.label}
                    {withNumbers.has(m.id) ? "" : " (no numbers yet)"}
                  </span>
                </label>
              ))}
            </fieldset>
            {mayPublish && <button className="btn btn-ghost self-start">Save numbers</button>}
          </form>
          <p className="text-sm text-muted">
            {!settings.publicOn ? (
              <>
                The team&rsquo;s public page is off, so no profile is visible yet.{" "}
                <Link href={`/t/${teamId}/prospect/settings`} className="underline">
                  Turn it on
                </Link>
              </>
            ) : live ? (
              <>
                Public at{" "}
                <Link href={`/p/${settings.slug}/${profile.token}`} target="_blank" className="font-mono break-all underline">
                  {`${base}/p/${settings.slug}/${profile.token}`}
                </Link>
              </>
            ) : (
              "Not public."
            )}
          </p>
        </div>
      </section>

      {/* ---------- plans ---------- */}
      <section id="plans" className="flex scroll-mt-32 flex-col gap-3">
        <h2 className="text-2xl">Development plans</h2>
        {plans.length === 0 && <p className="card p-4 text-sm text-muted">No plan yet. The player sees their plans on their phone and logs workouts against them.</p>}
        {plans.map((plan) => (
          <PlanCard key={plan.id} plan={plan}>
            {mayEdit && (
              <div className="flex flex-wrap gap-4 text-sm">
                <form action={setPlanActiveAction.bind(null, teamId, playerId, plan.id, !plan.active)}>
                  <button className="text-muted underline">{plan.active ? "Pause" : "Restart"}</button>
                </form>
                <form action={deletePlanAction.bind(null, teamId, playerId, plan.id)}>
                  <button className="text-bad underline">Delete plan</button>
                </form>
              </div>
            )}
          </PlanCard>
        ))}
        {mayEdit && (
          <details className="card p-4">
            <summary className="cursor-pointer font-semibold">Write a new plan</summary>
            <form action={createPlanAction.bind(null, teamId, playerId)} className="mt-3 flex flex-col gap-3">
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="flex flex-col gap-1">
                  <span className="label">Plan name</span>
                  <input name="name" maxLength={80} className="input" placeholder="Offseason strength" required />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="label">Kind</span>
                  <select name="kind" className="input">
                    {CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {CATEGORY_LABEL[c]}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="flex flex-col gap-1">
                  <span className="label">Starts</span>
                  <input type="date" name="startsOn" className="input" />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="label">Ends</span>
                  <input type="date" name="endsOn" className="input" />
                </label>
              </div>
              <label className="flex flex-col gap-1">
                <span className="label">Notes for the player</span>
                <textarea name="notes" rows={2} maxLength={1000} className="input py-2" placeholder="Three days a week. Add weight only when every rep is clean." />
              </label>
              <div>
                <span className="label">Exercises</span>
                <p className="mb-2 text-xs text-muted">Pick a measurable to track it over time, or type any exercise. Blank rows are ignored.</p>
                <ul className="flex flex-col gap-2">
                  {Array.from({ length: 8 }, (_, i) => (
                    <li key={i} className="grid grid-cols-2 gap-2 border border-line p-2 sm:grid-cols-[1.2fr_1.2fr_4rem_4rem_1fr]">
                      <select name="metricId" className="input" aria-label="Measurable" defaultValue="">
                        <option value="">Not a measurable</option>
                        {metrics.map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.label} ({CATEGORY_LABEL[m.category].toLowerCase()})
                          </option>
                        ))}
                      </select>
                      <input name="exercise" maxLength={60} className="input" placeholder="Or type an exercise" aria-label="Exercise" />
                      <input name="sets" type="number" min={1} max={50} className="input" placeholder="Sets" aria-label="Sets" />
                      <input name="reps" type="number" min={1} max={500} className="input" placeholder="Reps" aria-label="Reps" />
                      <input name="target" maxLength={40} className="input col-span-2 sm:col-span-1" placeholder="Goal: 225 lb" aria-label="Goal" />
                    </li>
                  ))}
                </ul>
              </div>
              <button className="btn btn-primary self-start">Save plan</button>
            </form>
          </details>
        )}
      </section>

      {/* ---------- workouts ---------- */}
      <section id="workouts" className="flex scroll-mt-32 flex-col gap-3">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <h2 className="text-2xl">Progress and workouts</h2>
          {mayEdit && (
            <div className="flex gap-2">
              {CATEGORIES.map((c) => (
                <Link key={c} href={`/t/${teamId}/prospect/${playerId}/log?kind=${c}`} className="btn btn-ghost">
                  Log {CATEGORY_LABEL[c].toLowerCase()}
                </Link>
              ))}
            </div>
          )}
        </div>
        <ProgressList series={series} empty="No numbers yet. They appear here once a workout with a measurable is logged." />
        <h3 className="mt-2 text-lg">Recent workouts</h3>
        <WorkoutList
          workouts={workouts}
          empty="No workouts logged yet."
          workoutAction={
            mayEdit
              ? (w) => (
                  <form action={deleteWorkoutAction.bind(null, teamId, playerId, w.id)}>
                    <button className="text-sm text-muted underline">Delete this workout</button>
                  </form>
                )
              : undefined
          }
        />
      </section>

      {/* ---------- trainers ---------- */}
      <section id="trainers" className="flex scroll-mt-32 flex-col gap-3">
        <div>
          <h2 className="text-2xl">Outside trainers</h2>
          <p className="text-sm text-muted">A trainer sees only this player, and only the strength or speed data you choose. They never see grades, the playbook, messages or other players.</p>
        </div>
        {grants.map((g) => {
          const state = grantState(g, day);
          return (
            <div key={g.id} className={`card flex flex-col gap-2 p-4 text-sm ${state === "revoked" || state === "expired" ? "opacity-60" : ""}`}>
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <b>
                  {g.trainerName}
                  {g.organization ? `, ${g.organization}` : ""}
                </b>
                <span className="text-muted">{{ invited: "Invited, not accepted yet", live: "Has access", expired: "Expired", revoked: "Access ended" }[state]}</span>
              </div>
              <p className="text-muted">
                {g.scopes.map((s) => CATEGORY_LABEL[s]).join(" and ")} · {[g.canLog ? "can log workouts" : "view only", g.canVerify ? "can verify numbers" : ""].filter(Boolean).join(", ")}
                {g.expiresOn ? ` · until ${g.expiresOn}` : ""}
              </p>
              {state === "invited" && g.inviteCode && (
                <p>
                  Send the trainer this link. It works once: <span className="font-mono text-xs break-all select-all">{`${base}/trainer/join/${g.inviteCode}`}</span>
                </p>
              )}
              {mayPublish && (state === "invited" || state === "live") && (
                <form action={revokeGrantAction.bind(null, teamId, playerId, g.id)}>
                  <button className="text-bad underline">End access</button>
                </form>
              )}
            </div>
          );
        })}
        {mayPublish ? (
          <details className="card p-4">
            <summary className="cursor-pointer font-semibold">Give a trainer access</summary>
            <form action={createGrantAction.bind(null, teamId, playerId)} className="mt-3 flex flex-col gap-3">
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="flex flex-col gap-1">
                  <span className="label">Trainer&rsquo;s name</span>
                  <input name="trainerName" maxLength={80} className="input" required />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="label">Gym or business</span>
                  <input name="organization" maxLength={80} className="input" />
                </label>
              </div>
              <fieldset className="flex flex-wrap gap-x-5 gap-y-2 text-sm">
                <legend className="label mb-1">They can see</legend>
                {CATEGORIES.map((c) => (
                  <label key={c} className="flex items-center gap-2">
                    <input type="checkbox" name="scope" value={c} className="size-4" /> {CATEGORY_LABEL[c]} plans and numbers
                  </label>
                ))}
              </fieldset>
              <fieldset className="flex flex-col gap-2 text-sm">
                <legend className="label mb-1">They can also</legend>
                <label className="flex items-center gap-2">
                  <input type="checkbox" name="canLog" defaultChecked className="size-4" /> Log workouts and results
                </label>
                <label className="flex items-start gap-2">
                  <input type="checkbox" name="canVerify" className="mt-0.5 size-4" />
                  <span>
                    Verify numbers
                    <span className="block text-muted">A verified number is shown with the trainer&rsquo;s name and the date, including on the public profile.</span>
                  </span>
                </label>
              </fieldset>
              <label className="flex w-48 flex-col gap-1">
                <span className="label">Access ends (optional)</span>
                <input type="date" name="expiresOn" min={day} className="input" />
              </label>
              <button className="btn btn-primary self-start">Make the invite link</button>
            </form>
          </details>
        ) : (
          <p className="text-sm text-muted">Your role can&rsquo;t give trainers access. Ask your head coach or a coordinator.</p>
        )}
      </section>

      {/* ---------- knowledge ---------- */}
      <section id="knowledge" className="scroll-mt-32">
        <h2 className="mb-2 text-2xl">Football knowledge</h2>
        <div className="grid gap-3 sm:grid-cols-2">
          {(
            [
              ["Our playbook", "Quizzes on this team's own plays and lessons, from RepWon Install.", playbook, grades.playbook.total],
              ["Football concepts", "Quizzes from the shared Football basics library, the same for every school.", concepts, grades.concepts.total],
            ] as const
          ).map(([title, help, g, answered]) => (
            <div key={title} className="card p-4">
              <h3 className="text-lg">{title}</h3>
              <p className="text-3xl font-bold tabular-nums">{g ? `${g.percent}%` : "—"}</p>
              <p className="text-sm text-muted">{g ? `${g.answered} questions answered` : `${answered} of the ${MIN_GRADED} answers needed before a grade is shown`}</p>
              <p className="mt-1 text-sm text-muted">{help}</p>
            </div>
          ))}
        </div>
      </section>

      {/* ---------- highlights ---------- */}
      <section id="highlights" className="flex scroll-mt-32 flex-col gap-3">
        <h2 className="text-2xl">Hudl highlights</h2>
        {highlights.length > 0 && (
          <ul className="flex flex-col gap-2">
            {highlights.map((h) => (
              <li key={h.id} className="card flex flex-wrap items-center justify-between gap-3 p-3 text-sm">
                <a href={h.url} target="_blank" rel="noopener noreferrer" className="min-w-0 underline">
                  <b>{h.title}</b>
                  <span className="block truncate text-muted">{h.url}</span>
                </a>
                {mayEdit && (
                  <form action={removeHighlightAction.bind(null, teamId, playerId, h.id)}>
                    <button className="text-muted underline">Remove</button>
                  </form>
                )}
              </li>
            ))}
          </ul>
        )}
        {mayEdit && (
          <form action={addHighlightAction.bind(null, teamId, playerId)} className="card flex flex-wrap items-end gap-3 p-4">
            <label className="flex min-w-40 flex-1 flex-col gap-1">
              <span className="label">Title</span>
              <input name="title" maxLength={80} className="input" placeholder="Junior season" />
            </label>
            <label className="flex min-w-56 flex-[2] flex-col gap-1">
              <span className="label">Link to the reel on Hudl</span>
              <input name="url" maxLength={500} className="input" placeholder="https://www.hudl.com/video/..." inputMode="url" required />
            </label>
            <button className="btn btn-ghost">Add</button>
          </form>
        )}
      </section>
    </div>
  );
}
