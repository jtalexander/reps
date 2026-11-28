/**
 * One player's work, for his coach: what he did in the app, and for each
 * assigned study set his grade, what he got right and what he needs to go
 * over again. Scoped by team.
 *
 * A study set is the assigned quiz. Each question is right or wrong on the
 * player's latest answer, and the grade is right answers over all the set's
 * approved questions: 5 right out of 10 is 50%. A question not answered yet
 * is not right. (Study-set questions have no drawn plays; those are in the
 * real-play quizzes, where a drawing can earn half credit.)
 */
import "server-only";
import { and, desc, eq, gte, inArray, sql } from "drizzle-orm";
import { db, type Db } from "@/db";
import { answers, players, quizSessions, studySets } from "@/db/schema";
import { attempts, lessonProgress, questions, topics } from "@/db/teach-schema";
import { inGroups } from "@/domain/positions";

export interface SetQuestion {
  questionId: string;
  topic: string;
  prompt: string;
  /** the latest answer: 1 right, 0 wrong, or null when not answered yet */
  score: number | null;
  tries: number;
  answeredAt: Date | null;
}
export interface SetGrade {
  id: string;
  name: string;
  dueDate: string | null;
  questions: number;
  answered: number;
  right: SetQuestion[];
  /** answered, and the latest answer was not fully right */
  review: SetQuestion[];
  notAnswered: number;
  /** 0 to 1 over every question in the set */
  grade: number;
  /** finished on or before the due date, late, or not finished */
  status: "done" | "late" | "in_progress" | "not_started";
}

const RIGHT = 0.999;

/** His latest answer and number of tries for every question he has answered. */
async function latestAttempts(teamId: string, playerId: string, database: Db) {
  const rows = await database
    .select({ questionId: attempts.questionId, correct: attempts.correct, createdAt: attempts.createdAt })
    .from(attempts)
    .where(and(eq(attempts.teamId, teamId), eq(attempts.playerId, playerId)))
    .orderBy(desc(attempts.createdAt));
  const by = new Map<string, { score: number; tries: number; at: Date; firstDone: Date }>();
  for (const r of rows) {
    const e = by.get(r.questionId);
    if (e) {
      e.tries++;
      e.firstDone = r.createdAt;
    } else by.set(r.questionId, { score: r.correct ? 1 : 0, tries: 1, at: r.createdAt, firstDone: r.createdAt });
  }
  return by;
}

/** Each study set assigned to this player's positions, graded. */
export async function assignedSetGrades(teamId: string, playerId: string, database: Db = db): Promise<SetGrade[]> {
  const [player] = await database.select().from(players).where(and(eq(players.teamId, teamId), eq(players.id, playerId)));
  if (!player) return [];
  const sets = (await database.select().from(studySets).where(eq(studySets.teamId, teamId)).orderBy(desc(studySets.createdAt))).filter(
    (s) => s.topicIds.length > 0 && (s.positions.length === 0 || player.positions.some((pos) => inGroups(pos, s.positions))),
  );
  if (!sets.length) return [];
  const topicIds = [...new Set(sets.flatMap((s) => s.topicIds))];
  const qs = await database
    .select({ id: questions.id, topicId: questions.topicId, prompt: questions.prompt, topic: topics.name })
    .from(questions)
    .innerJoin(topics, eq(topics.id, questions.topicId))
    .where(and(eq(questions.teamId, teamId), eq(questions.status, "approved"), inArray(questions.topicId, topicIds)));
  const latest = await latestAttempts(teamId, playerId, database);
  return sets.map((s) => {
    const mine = qs.filter((q) => s.topicIds.includes(q.topicId));
    const rows: SetQuestion[] = mine.map((q) => {
      const a = latest.get(q.id);
      return { questionId: q.id, topic: q.topic, prompt: q.prompt, score: a ? a.score : null, tries: a?.tries ?? 0, answeredAt: a?.at ?? null };
    });
    const answered = rows.filter((r) => r.score !== null);
    const right = answered.filter((r) => r.score! >= RIGHT);
    const review = answered.filter((r) => r.score! < RIGHT).sort((a, b) => a.score! - b.score!);
    const grade = rows.length ? rows.reduce((t, r) => t + (r.score ?? 0), 0) / rows.length : 0;
    const finishedAt = answered.length === rows.length && rows.length ? new Date(Math.max(...answered.map((r) => r.answeredAt!.getTime()))) : null;
    const due = s.dueDate ? new Date(`${s.dueDate}T23:59:59`) : null;
    const status: SetGrade["status"] = finishedAt ? (due && finishedAt > due ? "late" : "done") : answered.length ? "in_progress" : "not_started";
    return { id: s.id, name: s.name, dueDate: s.dueDate, questions: rows.length, answered: answered.length, right, review, notAnswered: rows.length - answered.length, grade, status };
  });
}

/** Counts of what a player has done since `days` ago. */
export async function playerCounts(teamId: string, playerId: string, days: number, database: Db = db) {
  const since = new Date(Date.now() - days * 86_400_000);
  const [quiz] = await database
    .select({ started: sql<number>`count(*)::int`, finished: sql<number>`count(${quizSessions.finishedAt})::int` })
    .from(quizSessions)
    .where(and(eq(quizSessions.teamId, teamId), eq(quizSessions.playerId, playerId), gte(quizSessions.startedAt, since)));
  const [plays] = await database
    .select({ n: sql<number>`count(*)::int`, right: sql<number>`coalesce(sum(coalesce(${answers.score}, case when ${answers.correct} then 1 else 0 end)), 0)::float` })
    .from(answers)
    .where(and(eq(answers.teamId, teamId), eq(answers.playerId, playerId), gte(answers.createdAt, since)));
  const byMode = await database
    .select({ mode: attempts.mode, n: sql<number>`count(*)::int`, score: sql<number>`coalesce(avg(${attempts.score}), 0)::float` })
    .from(attempts)
    .where(and(eq(attempts.teamId, teamId), eq(attempts.playerId, playerId), gte(attempts.createdAt, since)))
    .groupBy(attempts.mode);
  const [lessons] = await database
    .select({ n: sql<number>`count(*)::int` })
    .from(lessonProgress)
    .where(and(eq(lessonProgress.teamId, teamId), eq(lessonProgress.playerId, playerId), gte(lessonProgress.completedAt, since)));
  const mode = (m: string) => byMode.find((r) => r.mode === m) ?? { n: 0, score: 0 };
  return {
    playQuizzes: { started: quiz?.started ?? 0, finished: quiz?.finished ?? 0, answers: plays?.n ?? 0, right: plays?.right ?? 0 },
    practice: { answers: mode("practice").n, score: mode("practice").score },
    lessonChecks: { answers: mode("learn").n, score: mode("learn").score },
    lessonsFinished: lessons?.n ?? 0,
  };
}
