"use server";
/** Coach actions for messages. Answering needs the messages permission; removing a message and the on/off switch need the head coach or an admin. All logged. */
import { revalidatePath } from "next/cache";
import { postAsCoach, removeMessage, setCoachGroups, setEmailPref, setMessaging, setThreadShared, setThreadStatus } from "@/server/messages";
import { audit } from "@/shared/access/audit";
import { requirePermission } from "@/shared/access/server";

type Result = { ok: true } | { ok: false; error: string };
const fail = (err: unknown): Result => ({ ok: false, error: err instanceof Error ? err.message : String(err) });
const fresh = (teamId: string) => revalidatePath(`/t/${teamId}/messages`, "layout");

export async function coachReplyAction(teamId: string, threadId: string, body: string): Promise<Result> {
  try {
    const { user, role } = await requirePermission(teamId, "messages.reply", "messages.replied", { threadId });
    await postAsCoach(teamId, { id: user.id, name: user.name, role }, threadId, body);
    fresh(teamId);
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

export async function threadStatusAction(teamId: string, threadId: string, status: "open" | "answered"): Promise<Result> {
  try {
    await requirePermission(teamId, "messages.reply");
    await setThreadStatus(teamId, threadId, status === "open" ? "open" : "answered");
    fresh(teamId);
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

export async function removeMessageAction(teamId: string, messageId: string): Promise<Result> {
  try {
    const { user } = await requirePermission(teamId, "team.manage");
    const row = await removeMessage(teamId, messageId, user.id);
    if (row) await audit(teamId, user, "messages.removed", { author: row.authorName, threadId: row.threadId, messageId: row.id });
    fresh(teamId);
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

/** A coach says which position groups are his. */
export async function setMyGroupsAction(teamId: string, groups: string[]): Promise<Result> {
  try {
    const { user } = await requirePermission(teamId, "messages.reply", "messages.positions_set", { groups: groups.join(" ") });
    await setCoachGroups(teamId, user.id, groups);
    fresh(teamId);
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

export async function setMessagingAction(teamId: string, enabled: boolean): Promise<Result> {
  try {
    const { user } = await requirePermission(teamId, "team.manage", "messages.switched", { on: enabled });
    await setMessaging(teamId, enabled, user.id);
    fresh(teamId);
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

/** A coach turns his own message emails on or off. */
export async function setEmailPrefAction(teamId: string, email: boolean): Promise<Result> {
  try {
    const { user } = await requirePermission(teamId, "messages.reply");
    await setEmailPref(teamId, user.id, email);
    fresh(teamId);
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

/** A coach stops (or starts) sharing a player's question with the rest of the team. */
export async function threadSharedAction(teamId: string, threadId: string, shared: boolean): Promise<Result> {
  try {
    await requirePermission(teamId, "messages.reply", "messages.shared_changed", { threadId, shared });
    await setThreadShared(teamId, threadId, shared);
    revalidatePath(`/t/${teamId}/messages`, "layout");
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}
