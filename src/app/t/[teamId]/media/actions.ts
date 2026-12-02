"use server";
/** Coach actions for teaching pictures and videos. Each checks the coach may change the playbook, and is logged. */
import { revalidatePath } from "next/cache";
import { deleteTeachMedia, finishTeachMedia, putTeachMediaPart, startTeachMedia, type NewMedia } from "@/server/teach-media";
import { requireEditor } from "@/shared/access/server";

type Result<T = object> = ({ ok: true } & T) | { ok: false; error: string };
const fail = (err: unknown): { ok: false; error: string } => ({ ok: false, error: err instanceof Error ? err.message : String(err) });

export async function startTeachMediaAction(teamId: string, input: NewMedia): Promise<Result<{ id: string; parts: number }>> {
  try {
    const { user } = await requireEditor(teamId, "teachMediaUploaded");
    return { ok: true, ...(await startTeachMedia(teamId, input, user.id)) };
  } catch (err) {
    return fail(err);
  }
}

export async function teachMediaPartAction(teamId: string, id: string, index: number, fd: FormData): Promise<Result> {
  try {
    await requireEditor(teamId);
    const piece = fd.get("piece");
    if (!(piece instanceof Blob)) throw new Error("No file piece.");
    await putTeachMediaPart(teamId, id, index, new Uint8Array(await piece.arrayBuffer()));
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

export async function finishTeachMediaAction(teamId: string, id: string): Promise<Result> {
  try {
    await requireEditor(teamId);
    await finishTeachMedia(teamId, id);
    revalidatePath(`/t/${teamId}/media`);
    return { ok: true };
  } catch (err) {
    // an upload that didn't arrive whole is thrown away, not left half-stored
    await deleteTeachMedia(teamId, id).catch(() => undefined);
    return fail(err);
  }
}

export async function deleteTeachMediaAction(teamId: string, id: string): Promise<Result> {
  try {
    await requireEditor(teamId, "teachMediaDeleted");
    await deleteTeachMedia(teamId, id);
    revalidatePath(`/t/${teamId}/media`);
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}
