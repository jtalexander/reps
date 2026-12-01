/**
 * The audit log: who did what on a team, and when. Add-only. Server only.
 */
import "server-only";
import { desc, eq } from "drizzle-orm";
import { auditLog, db, type Db } from "@/shared/db";

export interface Actor {
  id: string | null;
  name: string;
}

/** Record one thing someone did. Never throws: a logging problem must not undo the work it describes. */
export async function audit(teamId: string, actor: Actor, action: string, detail: Record<string, unknown> = {}, database: Db = db) {
  try {
    await database.insert(auditLog).values({ teamId, actorId: actor.id, actorName: actor.name, action, detail });
  } catch (err) {
    console.error("audit log write failed", action, err);
  }
}

export async function listAudit(teamId: string, limit = 200, database: Db = db) {
  return database.select().from(auditLog).where(eq(auditLog.teamId, teamId)).orderBy(desc(auditLog.createdAt)).limit(limit);
}

/** Plain words for the actions that have them; the rest read as their own name. */
const LABEL: Record<string, string> = {
  "access.role_changed": "Changed a coach's role",
  "access.permission_changed": "Changed what a role can do",
  "access.permissions_reset": "Put role permissions back to the standard",
  "access.head_coach_handed_over": "Handed over the head coach's seat",
  "access.head_coach_change_requested": "Asked to change the head coach",
  "access.head_coach_change_approved": "Approved a head coach change",
  "access.head_coach_change_declined": "Declined a head coach change",
  "access.head_coach_change_cancelled": "Cancelled a head coach change request",
  "product.changed": "RepWon changed what the school has",
  "install.print_opened": "Opened the playbook print page",
  "messages.replied": "Answered a player's message",
  "messages.removed": "Hid a message from players",
  "messages.positions_set": "Set the positions they coach",
  "messages.shared_changed": "Changed whether a question is shared with the team",
  "messages.switched": "Turned messages on or off",
  "team.coach_invite_created": "Made a new coach invite link",
  "team.coach_invite_stopped": "Turned off the coach invite link",
  "team.coach_removed": "Removed a coach",
  "team.coach_title_set": "Set a coach's title",
  "team.join_code_reset": "Reset the player join code",
  "team.settings_saved": "Saved team settings",
  "roster.players_added": "Added players",
  "roster.player_updated": "Changed a player",
  "roster.player_removed": "Took a player off the roster",
  "roster.player_deleted": "Deleted a player and their data",
  "roster.account_created": "A player made their account",
  "roster.account_linked": "A player joined with their account",
  "roster.account_unlinked": "Took a player's account off their roster spot",
  "roster.password_reset": "Gave a player a new password",
  "prospect.profile_saved": "Changed a player's profile",
  "prospect.consent_requested": "Asked a parent or guardian for consent",
  "prospect.consent_recorded": "Recorded a parent or guardian's signed consent",
  "prospect.consent_given": "A parent or guardian gave consent",
  "prospect.consent_withdrawn": "Consent to publish was withdrawn",
  "prospect.published": "Published a player's profile",
  "prospect.unpublished": "Took a player's profile down",
  "prospect.group_switched": "Switched part of a public profile on or off",
  "prospect.measurables_picked": "Chose which numbers show on a profile",
  "prospect.page_saved": "Changed the team's public players page",
  "prospect.metric_added": "Added a measurable",
  "prospect.metric_retired": "Retired or restored a measurable",
  "prospect.plan_saved": "Wrote a development plan",
  "prospect.plan_changed": "Paused, restarted or deleted a development plan",
  "prospect.workout_logged": "Logged a workout",
  "prospect.workout_deleted": "Deleted a workout",
  "prospect.trainer_invited": "Gave a trainer access to a player",
  "prospect.trainer_joined": "A trainer accepted access to a player",
  "prospect.trainer_revoked": "Ended a trainer's access",
  "prospect.result_verified": "A trainer verified a number",
  "prospect.highlight_added": "Added a highlight reel link",
  "prospect.highlight_removed": "Removed a highlight reel link",
  "prospect.camp_saved": "Added or changed a camp",
  "prospect.camp_removed": "Removed a camp",
  "roster.all_players_deleted": "Deleted every player and their data",
  "scout.opponent_saved": "Saved an opponent",
  "scout.opponent_deleted": "Removed an opponent",
  "scout.play_saved": "Saved a scout play",
  "scout.play_removed": "Removed a scout play",
  "scout.install_changed": "Changed the week's scout install",
  "schedule.game_saved": "Saved a game",
  "schedule.game_deleted": "Removed a game",
};

export function auditLabel(action: string): string {
  if (LABEL[action]) return LABEL[action];
  // Install's own actions are logged by name: "install.approveAction" reads "Install: approve"
  const m = /^install\.(\w+?)(Action)?$/.exec(action);
  if (m) return `Install: ${m[1]!.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase()}`;
  return action;
}
