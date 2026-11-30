"use server";
import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { requestOrigin } from "@/lib/origin";
import { notifyCoaches, postAsPlayer, startQuestion } from "@/server/messages";
import { requirePlayer } from "@/server/player-session";
import { roleOverrides } from "@/shared/access/server";

type Result<T = object> = ({ ok: true } & T) | { ok: false; error: string };
const fail = (err: unknown): { ok: false; error: string } => ({ ok: false, error: err instanceof Error ? err.message : String(err) });

/** A player asks the staff a question. Who he is comes from his signed cookie. */
export async function askCoachAction(input: { to: string; aboutKind: string; aboutId: string | null; body: string; shared?: boolean }): Promise<Result<{ threadId: string }>> {
  try {
    const me = await requirePlayer();
    const origin = await requestOrigin();
    const threadId = await startQuestion(me.team.id, me.player, input);
    // the coach it is for gets an email, after the player has his answer back
    after(async () => notifyCoaches(me.team.id, threadId, origin, await roleOverrides(me.team.id)));
    revalidatePath("/study/messages");
    return { ok: true, threadId };
  } catch (err) {
    return fail(err);
  }
}

export async function playerReplyAction(threadId: string, body: string): Promise<Result> {
  try {
    const me = await requirePlayer();
    const origin = await requestOrigin();
    await postAsPlayer(me.team.id, me.player, threadId, body);
    after(async () => notifyCoaches(me.team.id, threadId, origin, await roleOverrides(me.team.id)));
    revalidatePath(`/study/messages/${threadId}`);
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}
