"use server";
import { redirect } from "next/navigation";
import type { QuizMode } from "@/domain/srs";
import { QUIZ_TYPES } from "@/domain/quiz";
import { requirePlayer, setStudyChoice, signOutPlayer } from "@/server/player-session";
import { answerQuestion, startSession } from "@/server/quiz";
import { getSessionUser } from "@/server/teams";
import { audit } from "@/shared/access/audit";
import { setOwnClassYear } from "@/shared/roster/server";

const MODES = new Set<string>(["mixed", "speed", ...QUIZ_TYPES]);

export async function startQuizAction(fd: FormData) {
  const me = await requirePlayer();
  const mode = String(fd.get("mode") ?? "mixed");
  const setId = String(fd.get("setId") ?? "") || null;
  const { session, questions } = await startSession({
    team: me.team,
    playerId: me.player.id,
    position: me.position,
    mode: (MODES.has(mode) ? mode : "mixed") as QuizMode,
    studySetId: setId,
    install: fd.get("install") === "1",
  });
  if (questions.length === 0) redirect("/study?empty=1");
  redirect(`/study/quiz/${session.id}`);
}

export async function answerAction(sessionId: string, index: number, given: string | string[], responseMs: number) {
  const me = await requirePlayer();
  return answerQuestion({ teamId: me.team.id, playerId: me.player.id, sessionId, index, given, responseMs });
}

export async function switchPositionAction(fd: FormData) {
  const me = await requirePlayer();
  const position = String(fd.get("position") ?? "").toUpperCase().slice(0, 4);
  if (position) await setStudyChoice({ playerId: me.player.id, position });
  redirect("/study");
}

export async function leaveAction() {
  await signOutPlayer();
  redirect("/");
}

/** The player's own graduation year, for every team they're on now (a reclass, say). Each team's log records it. */
export async function setClassYearAction(fd: FormData) {
  await requirePlayer();
  const user = await getSessionUser();
  if (!user) redirect("/join");
  const changed = await setOwnClassYear(user.id, String(fd.get("classYear") ?? ""));
  if (!changed) redirect("/study/account?year=bad");
  for (const c of changed) await audit(c.teamId, { id: user.id, name: user.name }, "roster.class_year_set_by_player", { playerId: c.playerId });
  redirect("/study/account?year=saved");
}
