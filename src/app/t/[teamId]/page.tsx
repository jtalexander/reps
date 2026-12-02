import Link from "next/link";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { players } from "@/db/schema";
import { coachInbox } from "@/server/messages";
import { listPlays } from "@/server/plays";
import { completeness, pct, resultsByPlay, scoreByWeek } from "@/server/results";
import { getAccess } from "@/shared/access/server";
import { duration, usageByPlayer } from "@/shared/usage/server";
import { topicOverview } from "@/teach/service";

export const metadata = { title: "Home" };

type Step = { label: string; detail?: string; href: string };

/**
 * The coach's home: what needs them next, the team's numbers at a glance, and
 * a few widgets (quiz trend, plays missed, study time, messages, setup).
 * Every number is the team's own; a widget with nothing yet says so.
 */
export default async function Dashboard({ params }: PageProps<"/t/[teamId]">) {
  const { teamId } = await params;
  const access = await getAccess(teamId);
  const { team } = access;
  const me = { id: access.user.id, name: access.user.name, role: access.role };
  const [stats, plays, roster, usage, weeks, byPlay, teach, inbox] = await Promise.all([
    completeness(teamId),
    listPlays(teamId),
    db.select({ id: players.id, name: players.name, jersey: players.jersey, userId: players.userId }).from(players).where(and(eq(players.teamId, teamId), eq(players.active, true))),
    usageByPlayer(teamId, 7),
    scoreByWeek(teamId, 6),
    resultsByPlay(teamId, 14),
    topicOverview(teamId),
    access.can("messages.reply") ? coachInbox(teamId, me) : Promise.resolve([]),
  ]);

  const toCheck = plays.filter((p) => p.status !== "approved").length;
  const install = plays.filter((p) => p.inInstall);
  const installApproved = install.filter((p) => p.status === "approved").length;
  const accounts = roster.filter((p) => p.userId).length;
  const studyBy = new Map<string, number>();
  for (const u of usage) studyBy.set(u.playerId, (studyBy.get(u.playerId) ?? 0) + (u.seconds ?? 0));
  const studied = roster.filter((p) => (studyBy.get(p.id) ?? 0) > 0).length;
  const study = roster
    .map((p) => ({ ...p, seconds: studyBy.get(p.id) ?? 0 }))
    .sort((a, b) => b.seconds - a.seconds)
    .slice(0, 6);
  const mostStudy = Math.max(1, ...study.map((s) => s.seconds));
  const scores = weeks.map((w) => ({ week: new Date(w.week), score: pct(w.correct, w.total) ?? 0 }));
  const latest = scores.at(-1)?.score ?? null;
  const change = scores.length >= 2 ? scores.at(-1)!.score - scores.at(-2)!.score : null;
  const misses = byPlay.filter((r) => r.total >= 3).slice(0, 5);
  const questions = inbox.filter((t) => t.thread.kind === "question" && t.thread.status === "open");
  const forMe = questions.filter((t) => t.forYou);
  const gaps = teach.reduce((n, t) => n + t.gapsOpen, 0);
  const s = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

  // what needs the coach, most pressing first: the first is the big card, the next three sit beside it
  const steps: Step[] = [];
  if (plays.length === 0) steps.push({ label: "Upload your playbook", detail: "A PDF of your plays. Reps splits it into plays and drafts each one.", href: "/uploads" });
  if (install.length > installApproved) steps.push({ label: `${s(install.length - installApproved, "play")} in this week's install to check`, detail: "Players only study and get quizzed on plays you've approved.", href: "/install" });
  if (forMe.length) steps.push({ label: `${s(forMe.length, "player question")} waiting`, detail: "Sent to you by your players.", href: "/messages" });
  if (roster.length === 0) steps.push({ label: "Add your players", detail: "First name, last initial, number and positions.", href: "/roster" });
  else if (accounts < roster.length) steps.push({ label: `${s(roster.length - accounts, "player")} without an account`, detail: `They join with the team code ${team.joinCode}.`, href: "/roster" });
  if (toCheck > 0) steps.push({ label: `${s(toCheck, "play")} to check before players see them`, detail: "Each takes about a minute.", href: "/plays" });
  if (gaps > 0) steps.push({ label: `${s(gaps, "question")} from Reps about your playbook`, detail: "Answer them so lessons can be approved.", href: "/teach" });
  const [next, ...waiting] = steps;

  const setup = [
    { done: plays.length > 0, label: "Upload your playbook", href: "/uploads" },
    { done: stats.approved > 0, label: "Approve your first plays", href: "/plays" },
    { done: roster.length > 0, label: "Add your players", href: "/roster" },
    { done: accounts > 0, label: `Players make accounts with ${team.joinCode}`, href: "/roster" },
    { done: install.length > 0, label: "Pick this week's install", href: "/install" },
  ];
  const setupDone = setup.filter((x) => x.done).length;
  const base = `/t/${teamId}`;
  const when = (d: Date) => d.toLocaleDateString("en-US", { month: "short", day: "numeric" });

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-sm text-muted">{team.name}</p>
          <h1 className="text-5xl leading-none">{team.installName || "This week"}</h1>
        </div>
        <div className="flex flex-wrap gap-2 text-sm font-semibold">
          {access.can("playbook.edit") && (
            <>
              <Link href={`${base}/plays/build`} className="rounded-lg border border-line bg-card px-3.5 py-2.5 hover:border-ink">
                + Draw a play
              </Link>
              <Link href={`${base}/plays/build?side=defense`} className="rounded-lg border border-line bg-card px-3.5 py-2.5 hover:border-ink">
                + Defensive call
              </Link>
              <Link href={`${base}/uploads`} className="rounded-lg border border-line bg-card px-3.5 py-2.5 hover:border-ink">
                Upload pages
              </Link>
            </>
          )}
          <Link href={`${base}/install`} className="rounded-lg bg-brand px-3.5 py-2.5 font-bold text-brand-ink hover:opacity-90">
            This week&rsquo;s install
          </Link>
        </div>
      </div>

      <section aria-label="Next step" className="grid gap-4 md:grid-cols-3">
        {next ? (
          <Link href={base + next.href} className={`flex flex-wrap items-center justify-between gap-4 rounded-xl bg-brand p-5 text-brand-ink ${waiting.length ? "md:col-span-2" : "md:col-span-3"}`}>
            <span className="min-w-0">
              <span className="block font-label text-sm font-semibold tracking-widest">NEXT STEP</span>
              <span className="mt-1 block font-display text-3xl leading-tight font-extrabold">{next.label}</span>
              {next.detail && <span className="mt-1 block text-sm">{next.detail}</span>}
            </span>
            <span className="rounded-lg bg-bg px-4 py-3 font-bold whitespace-nowrap text-brand">Go →</span>
          </Link>
        ) : (
          <div className="rounded-xl border border-ok/40 bg-ok-bg p-5 md:col-span-3">
            <span className="block font-label text-sm font-semibold tracking-widest text-ok">ALL CAUGHT UP</span>
            <span className="mt-1 block font-display text-3xl font-extrabold">Every play is checked and nothing is waiting on you</span>
          </div>
        )}
        {waiting.length > 0 && (
          <div className="card flex flex-col gap-2.5 p-4 text-sm">
            <span className="font-label text-xs font-semibold tracking-widest text-muted">ALSO WAITING</span>
            {waiting.slice(0, 3).map((w) => (
              <Link key={w.label} href={base + w.href} className="underline-offset-2 hover:text-brand hover:underline">
                {w.label}
              </Link>
            ))}
          </div>
        )}
      </section>

      <section aria-label="Key numbers" className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Tile href={`${base}/plays`} label="Plays approved" value={String(stats.approved)} of={`of ${plays.length}`} bar={plays.length ? stats.approved / plays.length : 0} tone="ok" note="Only approved plays reach quizzes" />
        <Tile href={`${base}/install`} label="This week's install" value={String(install.length)} of={install.length === 1 ? "play" : "plays"} bar={install.length ? installApproved / install.length : 0} tone="brand" note={install.length ? `${installApproved} approved` : "Nothing picked yet"} />
        <Tile href={`${base}/results`} label="Players studying" value={String(studied)} of={`of ${roster.length}`} bar={roster.length ? studied / roster.length : 0} tone="brand" note={`Last 7 days · code ${team.joinCode}`} />
        <Tile
          href={`${base}/results`}
          label="Team quiz score"
          value={latest === null ? "—" : `${latest}%`}
          of={change === null ? "" : `${change >= 0 ? "▲" : "▼"} ${Math.abs(change)}`}
          ofTone={change === null ? undefined : change >= 0 ? "ok" : "bad"}
          bar={latest === null ? 0 : latest / 100}
          tone="ok"
          note={latest === null ? "No quizzes taken yet" : "This week, vs last week"}
        />
      </section>

      <section className="grid gap-4 lg:grid-cols-3">
        <figure className="card m-0 flex flex-col gap-3 p-5 lg:col-span-2">
          <figcaption className="font-label text-lg font-semibold tracking-wide">
            {scores.length >= 2 ? `Quiz score: ${scores[0]!.score}% to ${latest}% over ${scores.length} weeks` : "Quiz score by week"}
          </figcaption>
          {scores.length >= 2 ? (
            <>
              <div className="relative h-48">
                <svg role="img" aria-label={`Team quiz score by week: ${scores.map((x) => `${x.score}%`).join(", ")}`} viewBox="0 0 600 200" preserveAspectRatio="none" className="absolute inset-0 h-full w-full">
                  {[25, 50, 75].map((g) => (
                    <line key={g} x1="0" x2="600" y1={200 - g * 2} y2={200 - g * 2} stroke="var(--line)" vectorEffect="non-scaling-stroke" />
                  ))}
                  <polygon points={`0,200 ${scores.map((x, i) => `${(i / (scores.length - 1)) * 600},${200 - x.score * 2}`).join(" ")} 600,200`} fill="var(--suggest-bg)" />
                  <polyline points={scores.map((x, i) => `${(i / (scores.length - 1)) * 600},${200 - x.score * 2}`).join(" ")} fill="none" stroke="var(--brand)" strokeWidth="3" vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
                </svg>
                {[75, 50, 25].map((g) => (
                  <span key={g} className="absolute left-0 text-xs text-muted" style={{ top: `${100 - g - 4}%` }}>
                    {g}%
                  </span>
                ))}
              </div>
              <div className="flex justify-between text-xs text-muted">
                {scores.map((x) => (
                  <span key={x.week.toISOString()}>{when(x.week)}</span>
                ))}
              </div>
            </>
          ) : (
            <p className="flex h-48 items-center justify-center rounded-lg border border-dashed border-line px-6 text-center text-sm text-muted">The team&rsquo;s score shows here week by week once players have taken quizzes for two weeks.</p>
          )}
        </figure>

        <section className="card flex flex-col gap-3 p-5">
          <div className="flex items-baseline justify-between gap-2">
            <h2 className="font-label text-lg font-semibold tracking-wide">Plays the team misses</h2>
            <span className="text-xs text-muted">14 days</span>
          </div>
          {misses.length ? (
            misses.map((r) => {
              const p = pct(r.correct, r.total) ?? 0;
              const tone = p < 60 ? "bg-bad" : p < 75 ? "bg-warn" : "bg-ok";
              return (
                <Link key={r.playId} href={`${base}/plays/${r.playId}`} className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-1 text-sm hover:text-brand">
                  <span className="truncate">{r.name}</span>
                  <b className={p < 60 ? "text-bad" : p < 75 ? "text-warn" : "text-ok"}>{p}%</b>
                  <span className="col-span-2 h-1.5 overflow-hidden rounded bg-line">
                    <span className={`block h-full ${tone}`} style={{ width: `${p}%` }} />
                  </span>
                </Link>
              );
            })
          ) : (
            <p className="text-sm text-muted">No play has been answered three times in the last 14 days yet.</p>
          )}
          <Link href={`${base}/results`} className="mt-auto text-sm text-brand">
            All results →
          </Link>
        </section>
      </section>

      <section className="grid gap-4 lg:grid-cols-3">
        <section className="card flex flex-col gap-3 p-5">
          <div className="flex items-baseline justify-between gap-2">
            <h2 className="font-label text-lg font-semibold tracking-wide">Study time this week</h2>
            <span className="text-xs text-muted">
              {studied} of {roster.length}
            </span>
          </div>
          {study.some((x) => x.seconds > 0) ? (
            <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2 text-sm">
              {study.map((p) => (
                <div key={p.id} className="contents">
                  <span className="truncate">
                    {p.name}
                    {p.jersey ? ` #${p.jersey}` : ""}
                  </span>
                  <span className="h-2 overflow-hidden rounded bg-line">
                    <span className="block h-full bg-brand" style={{ width: `${(p.seconds / mostStudy) * 100}%` }} />
                  </span>
                  <span className="text-muted tabular-nums">{duration(p.seconds)}</span>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-sm text-muted">{roster.length ? "Nobody has studied in the last 7 days." : "Add players to see who studies."} Idle time is left out.</p>
          )}
        </section>

        <section className="card flex flex-col gap-3 p-5">
          <div className="flex items-baseline justify-between gap-2">
            <h2 className="font-label text-lg font-semibold tracking-wide">Messages</h2>
            {access.can("messages.reply") && (
              <Link href={`${base}/messages`} className="text-sm text-brand">
                Open →
              </Link>
            )}
          </div>
          {!access.can("messages.reply") ? (
            <p className="text-sm text-muted">Your role doesn&rsquo;t answer players&rsquo; messages.</p>
          ) : questions.length ? (
            questions.slice(0, 3).map((t) => (
              <Link key={t.thread.id} href={`${base}/messages/${t.thread.id}`} className="flex flex-col gap-0.5 rounded-lg bg-card-2 px-3 py-2.5 text-sm hover:text-brand">
                <span className="truncate">
                  <b>{t.player ?? "A player"}</b> · {t.thread.subject}
                  {t.unread > 0 && <span className="ml-2 rounded bg-brand px-1.5 py-0.5 text-xs font-bold text-brand-ink">{t.unread} new</span>}
                </span>
                <span className="text-xs text-muted">
                  {t.forYou ? "Sent to you" : "Another coach's"} · {when(t.thread.lastMessageAt)}
                </span>
              </Link>
            ))
          ) : (
            <p className="text-sm text-muted">No open questions from players.</p>
          )}
        </section>

        {setupDone < setup.length ? (
          <section className="card flex flex-col gap-3 p-5">
            <h2 className="font-label text-lg font-semibold tracking-wide">
              Season setup · {setupDone} of {setup.length}
            </h2>
            <ol className="flex flex-col gap-2 text-sm">
              {setup.map((x, i) => (
                <li key={x.label} className="flex items-center gap-2.5">
                  <span className={`inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold ${x.done ? "bg-ok-bg text-ok" : "border-2 border-line text-muted"}`}>{x.done ? "✓" : i + 1}</span>
                  {x.done ? (
                    <span className="text-muted">{x.label}</span>
                  ) : (
                    <Link href={base + x.href} className="underline hover:text-brand">
                      {x.label}
                    </Link>
                  )}
                </li>
              ))}
            </ol>
          </section>
        ) : (
          <Link href={`${base}/teach`} className="card flex flex-col gap-2 p-5 hover:border-ink">
            <h2 className="font-label text-lg font-semibold tracking-wide">Lessons</h2>
            <span className="font-display text-4xl leading-none font-extrabold">{teach.length}</span>
            <span className="text-sm text-muted">
              topics · {s(gaps, "question")} from Reps · {teach.reduce((n, t) => n + t.lessonsApproved + t.questionsApproved, 0)} live
            </span>
          </Link>
        )}
      </section>
    </div>
  );
}

function Tile({ href, label, value, of, ofTone, bar, tone, note }: { href: string; label: string; value: string; of: string; ofTone?: "ok" | "bad"; bar: number; tone: "ok" | "brand"; note: string }) {
  return (
    <Link href={href} className="card flex flex-col gap-1.5 p-4 hover:border-ink">
      <span className="text-sm text-muted">{label}</span>
      <span className="font-display text-4xl leading-none font-extrabold">
        {value} <span className={`text-xl ${ofTone === "ok" ? "text-ok" : ofTone === "bad" ? "text-bad" : "text-muted"}`}>{of}</span>
      </span>
      <span className="h-1.5 overflow-hidden rounded bg-line" aria-hidden>
        <span className={`block h-full ${tone === "ok" ? "bg-ok" : "bg-brand"}`} style={{ width: `${Math.round(Math.min(1, bar) * 100)}%`, minWidth: bar > 0 ? 4 : 0 }} />
      </span>
      <span className="text-xs text-muted">{note}</span>
    </Link>
  );
}
