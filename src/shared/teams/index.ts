/**
 * Teams, coach sign-in guards and the team's saved football data, for any
 * RepWon product. Server only. For now these are re-exports of where Install
 * keeps them (docs/BREAKDOWN-AUDIT.md section 3.2).
 */
import "server-only";

export { getSessionUser, requireCoach, requireUser, teamsForUser } from "@/server/teams";
export type { SessionUser } from "@/server/teams";
export { currentPlayer, requirePlayer } from "@/server/player-session";
export { getBlocking } from "@/server/blocking";
export { getNaming } from "@/teach/naming";
export { nameDrawnPlay } from "@/teach/name-drawing";
export type { NameGuess } from "@/teach/name-drawing";
export { listFormations } from "@/server/formations";
