/**
 * A player's quiz grades, for any RepWon product. Server only.
 *
 * Two grades, kept apart on purpose:
 *   - playbook: questions on the team's own plays and lessons;
 *   - concepts: questions from the shared Football basics library, the same
 *     for every team, so they compare across schools.
 * A question is right or wrong; only a drawn play earns half credit, so both
 * are a sum of credit over questions answered (as in server/results.ts).
 */
import "server-only";
import { and, eq, isNotNull, isNull, sql } from "drizzle-orm";
import { db, type Db } from "@/db";
import { answers } from "@/db/schema";
import { attempts, questions, topics } from "@/db/teach-schema";

export interface GradeTotals {
  credit: number;
  total: number;
}
export interface KnowledgeGrades {
  playbook: GradeTotals;
  concepts: GradeTotals;
}

export async function knowledgeGrades(teamId: string, playerId: string, database: Db = db): Promise<KnowledgeGrades> {
  const [plays] = await database
    .select({
      credit: sql<number>`coalesce(sum(coalesce(${answers.score}, case when ${answers.correct} then 1 else 0 end)), 0)::float`,
      total: sql<number>`count(*)::int`,
    })
    .from(answers)
    .where(and(eq(answers.teamId, teamId), eq(answers.playerId, playerId)));
  const lessonTotals = async (library: boolean): Promise<GradeTotals> => {
    const [row] = await database
      .select({ credit: sql<number>`coalesce(sum(${attempts.score}), 0)::float`, total: sql<number>`count(*)::int` })
      .from(attempts)
      .innerJoin(questions, and(eq(questions.id, attempts.questionId), eq(questions.teamId, teamId)))
      .innerJoin(topics, and(eq(topics.id, questions.topicId), eq(topics.teamId, teamId)))
      .where(and(eq(attempts.teamId, teamId), eq(attempts.playerId, playerId), library ? isNotNull(topics.libraryKey) : isNull(topics.libraryKey)));
    return { credit: row?.credit ?? 0, total: row?.total ?? 0 };
  };
  const [own, concepts] = await Promise.all([lessonTotals(false), lessonTotals(true)]);
  return {
    playbook: { credit: (plays?.credit ?? 0) + own.credit, total: (plays?.total ?? 0) + own.total },
    concepts,
  };
}
