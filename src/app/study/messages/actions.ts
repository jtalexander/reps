"use server";
import { revalidatePath } from "next/cache";
import { postAsPlayer, startQuestion } from "@/server/messages";
import { requirePlayer } from "@/server/player-session";

type Result<T = object> = ({ ok: true } & T) | { ok: false; error: string };
const fail = (err: unknown): { ok: false; error: string } => ({ ok: false, error: err instanceof Error ? err.message : String(err) });

/** A player asks the staff a question. Who he is comes from his signed cookie. */
export async function askCoachAction(input: { to: string; aboutKind: string; aboutId: string | null; body: string }): Promise<Result<{ threadId: string }>> {
  try {
    const me = await requirePlayer();
    const threadId = await startQuestion(me.team.id, me.player, input);
    revalidatePath("/study/messages");
    return { ok: true, threadId };
  } catch (err) {
    return fail(err);
  }
}

export async function playerReplyAction(threadId: string, body: string): Promise<Result> {
  try {
    const me = await requirePlayer();
    await postAsPlayer(me.team.id, me.player, threadId, body);
    revalidatePath(`/study/messages/${threadId}`);
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}
