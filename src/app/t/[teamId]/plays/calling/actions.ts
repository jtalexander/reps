"use server";
/** "Describe how you call it": both actions re-check that the signed-in coach may edit the team's playbook. */
import { revalidatePath } from "next/cache";
import { applySystem, proposeSystem, type SystemProposal } from "@/server/call-system";
import { requireEditor } from "@/shared/access/server";

type Result<T = object> = ({ ok: true } & T) | { ok: false; error: string };
const fail = (err: unknown): { ok: false; error: string } => ({ ok: false, error: err instanceof Error ? err.message : String(err) });

/** Reps reads the description and shows what it would set up. Nothing is saved. */
export async function proposeSystemAction(teamId: string, description: string, bandId: string | null): Promise<Result<{ proposal: SystemProposal }>> {
  try {
    await requireEditor(teamId, "proposeSystemAction");
    return { ok: true, proposal: await proposeSystem(teamId, String(description), bandId ? String(bandId).slice(0, 16) : null) };
  } catch (err) {
    return fail(err);
  }
}

/** Save the setup the coach looked at. */
export async function applySystemAction(teamId: string, bandId: string, setup: unknown, description: string): Promise<Result> {
  try {
    await requireEditor(teamId, "applySystemAction");
    await applySystem(teamId, String(bandId).slice(0, 16), setup, String(description));
    revalidatePath(`/t/${teamId}/plays/calling`);
    revalidatePath(`/t/${teamId}/plays/wristband`);
    revalidatePath(`/t/${teamId}/gameplan`);
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}
