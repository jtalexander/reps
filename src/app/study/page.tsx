import Link from "next/link";
import { and, eq, lte, sql } from "drizzle-orm";
import { db } from "@/db";
import { answers, srsItems } from "@/db/schema";
import { candidates, QUIZ_TYPE_LABEL, typesForPositions } from "@/domain/quiz";
import { requirePlayer } from "@/server/player-session";
import { contextFor, quizPlays } from "@/server/quiz";
import { installPlayIds } from "@/teach/install";
import { scoutInstall } from "@/breakdown/scout/service";
import { hasProduct } from "@/shared/access/server";
import { messagingOn, playerUnread } from "@/server/messages";
import { listTeachMedia } from "@/server/teach-media";
import { leaveAction, startQuizAction, switchPositionAction } from "./actions";
import { TeachSection } from "./teach-section";
import { duration, usageByPlayer } from "@/shared/usage/server";
import { Usage } from "./usage";

export const metadata = { title: "Study" };

export default async function StudyHome({ searchParams }: PageProps<"/study">) {
  const { empty } = await searchParams;
  const me = await requirePlayer();
  const plays = await quizPlays(me.team.id);
  const thisWeek = await installPlayIds(me.team.id);
  const weekPlays = plays.filter((p) => thisWeek.has(p.id));
  // the opponent's plays the scout team runs this week (cards only, never quizzed)
  const messagesOn = await messagingOn(me.team.id);
  const newMessages = messagesOn ? await playerUnread(me.team.id, me.player) : 0;
  const signals = (await listTeachMedia(me.team.id, { purpose: "signal" })).length;
  const scoutCards = (await hasProduct(me.team.id, "breakdown")) ? (await scoutInstall(me.team.id)).length : 0;
  const [due] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(srsItems)
    .where(and(eq(srsItems.playerId, me.player.id), lte(srsItems.dueAt, new Date())));
  const [week] = await db
    .select({ t: sql<number>`count(*)::int`, c: sql<number>`count(*) filter (where ${answers.correct})::int` })
    .from(answers)
    .where(and(eq(answers.playerId, me.player.id), sql`${answers.createdAt} > now() - interval '7 days'`));
  // only the kinds of question this player's plays can ask (a defender gets defense questions, a receiver offense)
  const asked = new Set(candidates(plays, contextFor(me.team, me.position)).map((c) => c.type));
  const types = typesForPositions([me.position]).filter((t) => asked.has(t));
  const otherPositions = me.player.positions.filter((p) => p !== me.position);

  const prospectOn = await hasProduct(me.team.id, "prospect");
  const seconds = (await usageByPlayer(me.team.id, 7)).filter((u) => u.playerId === me.player.id).reduce((t, u) => t + u.seconds, 0);
  const grade = week?.t ? Math.round((week.c / week.t) * 100) : null;
  const tiles: Array<[string, string, string]> = [
    ["This week", grade === null ? "—" : `${grade}%`, week?.t ? `${week.t} play questions answered` : "No play quizzes yet this week"],
    ["Due for review", String(due?.n ?? 0), "Plays ready to come back around"],
    ["Plays to know", String(plays.length), thisWeek.size ? `${weekPlays.length} in this week's install` : "Approved by your coaches"],
    ["Time this week", seconds < 60 ? "0 min" : duration(seconds), "While you were working, not idle"],
  ];
  const links: Array<[string, string, string]> = [
    ...(messagesOn ? ([["/study/messages", `Messages${newMessages > 0 ? ` (${newMessages} new)` : ""}`, "Ask a coach, or talk with your position group"]] as Array<[string, string, string]>) : []),
    ...(signals > 0 ? ([["/study/signals", `Signals (${signals})`, "What each signal from the sideline means"]] as Array<[string, string, string]>) : []),
    ...(scoutCards > 0 ? ([["/study/scout", `Scout team cards (${scoutCards})`, "This week's opponent, for the scout team"]] as Array<[string, string, string]>) : []),
    ["/study/ask", "Ask the playbook", "Type a question and get the answer from your team's playbook"],
    ...(prospectOn ? ([["/study/prospect", "My development", "Your plan, workouts, progress and camps"]] as Array<[string, string, string]>) : []),
  ];
  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col gap-5 px-4 py-6 lg:max-w-6xl lg:gap-6 lg:px-8 lg:py-8">
      <Usage kind="home" />
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="eyebrow">
            <span className="h-px w-6 bg-brand" />
            {me.team.installName ?? "Your playbook"}
          </p>
          <h1 className="mt-1 text-4xl lg:text-5xl">Home</h1>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {otherPositions.length > 0 && (
            <form action={switchPositionAction} className="flex items-center gap-2 text-sm">
              <span className="text-muted">Study as:</span>
              {otherPositions.map((p) => (
                <button key={p} name="position" value={p} className="border border-line bg-card px-3 py-1 font-label text-xs font-bold tracking-widest uppercase hover:border-brand">
                  {p}
                </button>
              ))}
            </form>
          )}
          <form action={leaveAction} className="lg:hidden">
            <button className="text-sm text-muted underline">Sign out</button>
          </form>
        </div>
      </header>

      <section aria-label="Your numbers" className="grid grid-cols-2 gap-2 lg:grid-cols-4 lg:gap-3">
        {tiles.map(([label, value, note]) => (
          <div key={label} className="card flex flex-col gap-1 p-3 lg:p-4">
            <span className="font-label text-xs font-bold tracking-widest text-muted uppercase">{label}</span>
            <span className="text-3xl font-bold tabular-nums lg:text-4xl">{value}</span>
            <span className="text-xs text-muted">{note}</span>
          </div>
        ))}
      </section>

      {empty && <p className="bg-warn-bg px-3 py-2 text-sm text-warn">No questions for that yet. Your coach may still be approving plays.</p>}

      <div className="flex flex-col gap-5 lg:grid lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] lg:items-start lg:gap-6">
        <div className="flex min-w-0 flex-col gap-5">
          {(weekPlays.length > 0 || me.team.installName) && (
            <section className="card flex flex-col gap-3 border-brand p-4 lg:p-5">
              <p className="eyebrow">
                <span className="h-px w-6 bg-brand" />
                This week
              </p>
              {me.team.installName && <h2 className="text-2xl lg:text-3xl">{me.team.installName}</h2>}
              {weekPlays.length > 0 ? (
                <div className="grid gap-2 sm:grid-cols-2">
                  <form action={startQuizAction} className="contents">
                    <input type="hidden" name="install" value="1" />
                    <button name="mode" value="mixed" className="btn btn-primary min-h-12">
                      Quiz me on this week&apos;s plays ({weekPlays.length})
                    </button>
                  </form>
                  <Link href="/study/plays?week=1" className="btn btn-ghost min-h-12">
                    See this week&apos;s plays
                  </Link>
                </div>
              ) : (
                <p className="text-sm text-muted">Your coach&apos;s install topics come first below.</p>
              )}
            </section>
          )}

          <TeachSection teamId={me.team.id} playerId={me.player.id} position={me.position} />

          {plays.length > 0 && (
            <section className="card flex flex-col gap-3 p-4 lg:p-5">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h2 className="text-2xl">Play quizzes</h2>
                <span className="text-xs text-muted">
                  {plays.length} approved · {due?.n ?? 0} due{grade !== null ? ` · ${grade}% this week` : ""}
                </span>
              </div>
              <form action={startQuizAction} className="grid grid-cols-2 gap-2">
                <button name="mode" value="mixed" className="btn btn-primary min-h-12">
                  Quiz me on plays
                </button>
                <button name="mode" value="speed" className="btn btn-accent min-h-12">
                  ⚡ Speed round
                </button>
              </form>
              <Link href="/study/plays" className="btn btn-ghost min-h-11">
                See my plays ({plays.length})
              </Link>
              <details open={false} className="lg:hidden">
                <summary className="cursor-pointer text-sm text-muted">Practice one kind of question</summary>
                <form action={startQuizAction} className="mt-2 grid grid-cols-2 gap-2">
                  {types.map((t) => (
                    <button key={t} name="mode" value={t} className="btn btn-ghost min-h-11 text-xs">
                      {QUIZ_TYPE_LABEL[t]}
                    </button>
                  ))}
                </form>
              </details>
              {types.length > 0 && (
                <div className="hidden lg:block">
                  <h3 className="mb-2 text-sm font-semibold text-muted">Practice one kind of question</h3>
                  <form action={startQuizAction} className="grid grid-cols-3 gap-2">
                    {types.map((t) => (
                      <button key={t} name="mode" value={t} className="btn btn-ghost min-h-11 text-xs">
                        {QUIZ_TYPE_LABEL[t]}
                      </button>
                    ))}
                  </form>
                </div>
              )}
            </section>
          )}
        </div>

        <aside className="flex min-w-0 flex-col gap-2 lg:sticky lg:top-8">
          <h2 className="hidden text-2xl lg:block">More</h2>
          {links.map(([href, label, note]) => (
            <Link key={href} href={href} className="card flex flex-col gap-0.5 p-3 hover:border-brand lg:p-4">
              <span className="font-semibold">{label}</span>
              <span className="text-sm text-muted">{note}</span>
            </Link>
          ))}
        </aside>
      </div>
    </main>
  );
}
