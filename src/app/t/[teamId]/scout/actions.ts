"use server";
/** Coach actions for opponents, the schedule and scout playbooks. Every action checks the coach first. */
import { revalidatePath } from "next/cache";
import { archiveScoutPlay, deleteGame, deleteOpponent, saveGame, saveOpponent, saveScoutPlay, setScoutInstall, setScoutInstallAll } from "@/breakdown/scout/service";
import { genericFormationOf, genericPlay } from "@/breakdown/rules/name";
import { PlayDataSchema } from "@/shared/football";
import { requirePermission } from "@/shared/access/server";
import { nameDrawnPlay, type NameGuess } from "@/shared/teams";

type Result<T = object> = ({ ok: true } & T) | { ok: false; error: string };
const fail = (err: unknown): { ok: false; error: string } => {
  const issues = (err as { issues?: Array<{ message: string }> }).issues;
  return { ok: false, error: issues?.[0]?.message ?? (err instanceof Error ? err.message : String(err)) };
};
const fresh = (teamId: string) => {
  revalidatePath(`/t/${teamId}/scout`, "layout");
  revalidatePath(`/t/${teamId}/schedule`);
};

export async function saveOpponentAction(teamId: string, opponentId: string | null, input: unknown): Promise<Result<{ opponentId: string }>> {
  try {
    await requirePermission(teamId, "scout.edit", "scout.opponent_saved");
    const row = await saveOpponent(teamId, opponentId, input);
    fresh(teamId);
    return { ok: true, opponentId: row.id };
  } catch (err) {
    return fail(err);
  }
}

export async function deleteOpponentAction(teamId: string, opponentId: string): Promise<Result> {
  try {
    await requirePermission(teamId, "scout.edit", "scout.opponent_deleted");
    await deleteOpponent(teamId, opponentId);
    fresh(teamId);
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

/** Add a game. `newOpponent` adds the opponent in the same step when they aren't on the list yet. */
export async function saveGameAction(teamId: string, gameId: string | null, input: Record<string, unknown>, newOpponent: { name: string; season: number } | null): Promise<Result> {
  try {
    await requirePermission(teamId, "schedule.edit", "schedule.game_saved");
    let opponentId = input.opponentId;
    if (newOpponent) opponentId = (await saveOpponent(teamId, null, newOpponent)).id;
    await saveGame(teamId, gameId, { ...input, opponentId });
    fresh(teamId);
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

export async function deleteGameAction(teamId: string, gameId: string): Promise<Result> {
  try {
    await requirePermission(teamId, "schedule.edit", "schedule.game_deleted");
    await deleteGame(teamId, gameId);
    fresh(teamId);
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

/**
 * Suggest a name for an opponent's play. Our own words come first: the
 * formation of ours that lines up the same way, the play of ours drawn the
 * same way, or the concept in our naming rules. Where nothing of ours fits,
 * a plain name is filled in, so no scout card goes out unnamed.
 */
export async function nameScoutPlayAction(teamId: string, data: unknown): Promise<Result<{ guess: NameGuess }>> {
  try {
    await requirePermission(teamId, "scout.edit");
    const play = PlayDataSchema.parse(data);
    if (play.players.length > 20) throw new Error("Too many players.");
    const ours = await nameDrawnPlay(teamId, play);
    const parts = { ...ours.parts };
    // our playbook's "couldn't tell" notes are replaced by what was filled in instead
    const notes = ours.notes.filter((n) => !/couldn't match this lineup|^Pick the formation|couldn't tell which concept/.test(n));
    if (!parts.formation) {
      const f = genericFormationOf(play);
      if (f) {
        parts.formation = f.formation;
        parts.dir = f.dir;
        notes.push(`Formation: none of yours lines up like this, so it's named ${f.formation}. Change it if you'd call it something else.`);
      }
    }
    if (!parts.play) {
      const p = genericPlay(play);
      if (p) {
        parts.play = p.play;
        parts.playDir = p.playDir;
        notes.push(`Play: nothing in your playbook is drawn like this, so it's named ${p.play}. Change it if you'd call it something else.`);
      }
    }
    return { ok: true, guess: { parts, notes, same: ours.same } };
  } catch (err) {
    return fail(err);
  }
}

/** Save a play drawn in the builder into this opponent's scout playbook. Bound to the team, opponent and source by the page. */
export async function saveScoutPlayAction(teamId: string, opponentId: string, source: "drawn" | "film", playId: string | null, data: unknown): Promise<Result<{ playId: string }>> {
  try {
    const { user } = await requirePermission(teamId, "scout.edit", "scout.play_saved");
    const row = await saveScoutPlay(teamId, opponentId, playId, data, { userId: user.id, source });
    fresh(teamId);
    return { ok: true, playId: row.id };
  } catch (err) {
    return fail(err);
  }
}

export async function setScoutInstallAction(teamId: string, playId: string, on: boolean): Promise<Result> {
  try {
    await requirePermission(teamId, "scout.edit", "scout.install_changed");
    await setScoutInstall(teamId, playId, on);
    fresh(teamId);
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

export async function setScoutInstallAllAction(teamId: string, opponentId: string, on: boolean): Promise<Result> {
  try {
    await requirePermission(teamId, "scout.edit", "scout.install_changed");
    await setScoutInstallAll(teamId, opponentId, on);
    fresh(teamId);
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

export async function removeScoutPlayAction(teamId: string, playId: string): Promise<Result> {
  try {
    await requirePermission(teamId, "scout.edit", "scout.play_removed");
    await archiveScoutPlay(teamId, playId);
    fresh(teamId);
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}
