import Link from "next/link";
import { and, eq } from "drizzle-orm";
import { notFound } from "next/navigation";
import { db } from "@/db";
import { players } from "@/db/schema";
import { QUIZ_TYPE_LABEL, type QuizType } from "@/domain/quiz";
import { pct, playerPlayResults, resultsByType } from "@/server/results";
import { assignedSetGrades, playerCounts } from "@/server/player-report";
import { getAccess } from "@/shared/access/server";
import type { ActivityKind } from "@/shared/db";
import { duration, KIND_LABEL, playerVisits, usageByPlayer } from "@/shared/usage/server";

export default async function PlayerResults({ params }: PageProps<"/t/[teamId]/results/[playerId]">) {
  const { teamId, playerId } = await params;
  // players' results are a permission: a role without it can't open them
  if (!(await getAccess(teamId)).can("results.view")) notFound();
  if (!/^[0-9a-f-]{36}$/i.test(playerId)) notFound();
  const [player] = await db.select().from(players).where(and(eq(players.teamId, teamId), eq(players.id, playerId)));
  if (!player) notFound();
  const [sets, week, month, usage7, usage30, visits] = await Promise.all([
    assignedSetGrades(teamId, playerId),
    playerCounts(teamId, playerId, 7),
    playerCounts(teamId, playerId, 30),
    usageByPlayer(teamId, 7),
    usageByPlayer(teamId, 30),
    playerVisits(teamId, playerId, 12),
  ]);
  const mine = (rows: typeof usage7) => rows.filter((r) => r.playerId === playerId);
  const kinds = [...new Set(mine(usage30).map((r) => r.kind))] as ActivityKind[];
  const secs = (rows: typeof usage7, kind?: ActivityKind) => mine(rows).filter((r) => !kind || r.kind === kind).reduce((t, r) => t + r.seconds, 0);
  const idle = (rows: typeof usage7, kind?: ActivityKind) => mine(rows).filter((r) => !kind || r.kind === kind).reduce((t, r) => t + (r.idleSeconds ?? 0), 0);
  const statusLabel = { done: "Done", late: "Done late", in_progress: "In progress", not_started: "Not started" } as const;
  const day = (d: Date) => d.toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  const byType = await resultsByType(teamId, playerId);
  const rows = await playerPlayResults(teamId, playerId);
  const byPlay = new Map<string, { name: string; types: Record<string, { c: number; t: number }> }>();
  for (const r of rows) {
    const e = byPlay.get(r.playId) ?? { name: r.name, types: {} };
    e.types[r.quizType] = { c: r.correct, t: r.total };
    byPlay.set(r.playId, e);
  }
  const types = [...new Set(rows.map((r) => r.quizType))];
  return (
    <div className="flex flex-col gap-6">
      <div>
        <Link href={`/t/${teamId}/results`} className="text-sm text-muted underline">
          Results
        </Link>
        <h1 className="mt-1 text-4xl">
          {player.name} <span className="text-base font-normal text-muted">{player.positions.join(" ")}</span>
        </h1>
      </div>
      <section className="flex flex-col gap-2">
        <h2 className="text-2xl">Time in the app</h2>
        <div className="card overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-left text-xs text-muted">
              <tr>
                <th className="p-2">Where</th>
                <th className="p-2 text-right">Last 7 days</th>
                <th className="p-2 text-right">Last 30 days</th>
                <th className="p-2 text-right">Idle, 30 days</th>
              </tr>
            </thead>
            <tbody>
              {kinds.map((k) => (
                <tr key={k} className="border-t border-line">
                  <td className="p-2">{KIND_LABEL[k]}</td>
                  <td className="p-2 text-right tabular-nums">{duration(secs(usage7, k))}</td>
                  <td className="p-2 text-right tabular-nums">{duration(secs(usage30, k))}</td>
                  <td className="p-2 text-right text-muted tabular-nums">{duration(idle(usage30, k))}</td>
                </tr>
              ))}
              <tr className="border-t border-line font-semibold">
                <td className="p-2">All of it</td>
                <td className="p-2 text-right tabular-nums">{duration(secs(usage7))}</td>
                <td className="p-2 text-right tabular-nums">{duration(secs(usage30))}</td>
                <td className="p-2 text-right text-muted tabular-nums">{duration(idle(usage30))}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <p className="text-xs text-muted">Counted only while a page is open in front of the player and they are doing something. After two minutes with no touch, typing, scrolling or video playing, the time goes under Idle instead, and isn&rsquo;t part of the totals. Time before this was switched on isn&rsquo;t here. Film shows up once players can watch film in the app.</p>
        {visits.length > 0 && (
          <details className="text-sm">
            <summary className="cursor-pointer text-muted">Recent visits</summary>
            <ul className="mt-1 flex flex-col">
              {visits.map((v) => (
                <li key={v.id} className="flex justify-between gap-3 border-t border-line py-1">
                  <span>{KIND_LABEL[v.kind]}</span>
                  <span className="tabular-nums text-muted">
                    {day(v.startedAt)} · {duration(v.seconds)}
                  </span>
                </li>
              ))}
            </ul>
          </details>
        )}
      </section>

      <section className="flex flex-col gap-2">
        <h2 className="text-2xl">Activity</h2>
        <div className="card overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-left text-xs text-muted">
              <tr>
                <th className="p-2"></th>
                <th className="p-2 text-right">Last 7 days</th>
                <th className="p-2 text-right">Last 30 days</th>
              </tr>
            </thead>
            <tbody>
              {(
                [
                  ["Play quizzes taken", (c: typeof week) => `${c.playQuizzes.finished} finished of ${c.playQuizzes.started}`],
                  ["Play quiz questions", (c: typeof week) => (c.playQuizzes.answers ? `${Math.round(c.playQuizzes.right * 10) / 10} of ${c.playQuizzes.answers} right` : "none")],
                  ["Practice questions", (c: typeof week) => (c.practice.answers ? `${c.practice.answers} answered, ${Math.round(c.practice.score * 100)}%` : "none")],
                  ["Lesson check questions", (c: typeof week) => (c.lessonChecks.answers ? `${c.lessonChecks.answers} answered, ${Math.round(c.lessonChecks.score * 100)}%` : "none")],
                  ["Lessons finished", (c: typeof week) => String(c.lessonsFinished)],
                ] as const
              ).map(([label, show]) => (
                <tr key={label} className="border-t border-line">
                  <td className="p-2">{label}</td>
                  <td className="p-2 text-right tabular-nums">{show(week)}</td>
                  <td className="p-2 text-right tabular-nums">{show(month)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="flex flex-col gap-2">
        <h2 className="text-2xl">Assigned study sets</h2>
        {sets.length === 0 && <p className="text-sm text-muted">Nothing assigned to this player&rsquo;s positions.</p>}
        {sets.map((s) => (
          <details key={s.id} className="card p-3 text-sm">
            <summary className="flex cursor-pointer flex-wrap items-baseline justify-between gap-2">
              <span className="text-lg">{s.name}</span>
              <span className="tabular-nums">
                <b>{Math.round(s.grade * 100)}%</b> ({s.right.length} of {s.questions}){" "}
                <span className="text-muted">
                  · {s.right.length} right, {s.review.length} to review, {s.notAnswered} not answered · {statusLabel[s.status]}
                  {s.dueDate ? ` · due ${s.dueDate}` : ""}
                </span>
              </span>
            </summary>
            {s.review.length > 0 && (
              <div className="mt-3">
                <h3 className="font-semibold text-bad">Needs review</h3>
                <ul className="flex flex-col">
                  {s.review.map((q) => (
                    <li key={q.questionId} className="border-t border-line py-1.5">
                      {q.prompt}
                      <span className="block text-xs text-muted">
                        {q.topic} · missed on the latest try · {q.tries} {q.tries === 1 ? "try" : "tries"}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {s.right.length > 0 && (
              <div className="mt-3">
                <h3 className="font-semibold text-ok">Got right</h3>
                <ul className="flex flex-col">
                  {s.right.map((q) => (
                    <li key={q.questionId} className="border-t border-line py-1.5">
                      {q.prompt}
                      <span className="block text-xs text-muted">
                        {q.topic}
                        {q.tries > 1 ? ` · took ${q.tries} tries` : ""}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {s.notAnswered > 0 && <p className="mt-3 text-muted">{s.notAnswered} of {s.questions} questions not answered yet. The grade is right answers out of all {s.questions}.</p>}
          </details>
        ))}
      </section>

      <h2 className="text-2xl">Real-play quizzes</h2>
      {byType.length === 0 ? (
        <p className="text-sm text-muted">No quizzes taken yet.</p>
      ) : (
        <>
          <ul className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {byType.map((r) => (
              <li key={r.quizType} className="card p-3">
                <div className="text-xs text-muted">{QUIZ_TYPE_LABEL[r.quizType as QuizType] ?? r.quizType}</div>
                <div className="text-xl font-bold">{pct(r.correct, r.total)}%</div>
                <div className="text-xs text-muted">
                  {r.total} · {(r.avgMs / 1000).toFixed(1)}s
                </div>
              </li>
            ))}
          </ul>
          <div className="card overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-muted uppercase">
                <tr>
                  <th className="p-2">Play</th>
                  {types.map((t) => (
                    <th key={t} className="p-2 text-right">
                      {QUIZ_TYPE_LABEL[t as QuizType] ?? t}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {[...byPlay.entries()].map(([id, e]) => (
                  <tr key={id} className="border-t border-line">
                    <td className="p-2">{e.name}</td>
                    {types.map((t) => {
                      const v = e.types[t];
                      const p = v ? pct(v.c, v.t) : null;
                      return (
                        <td key={t} className={`p-2 text-right ${p != null && p < 70 ? "font-semibold text-bad" : ""}`}>
                          {v ? `${v.c}/${v.t}` : "—"}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
