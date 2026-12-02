"use server";
/**
 * Staff actions for Prospect. Every action checks a permission first:
 * `prospect.edit` for profiles, plans, workouts, highlights, camps and
 * measurables; `prospect.publish` for consent, publishing, the public page
 * and trainers. Each is written to the team's audit log.
 */
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { emailConfigured, sendEmail } from "@/lib/email";
import { appBaseUrl } from "@/lib/auth";
import { NotAllowed, requirePermission } from "@/shared/access/server";
import type { Permission } from "@/shared/access/permissions";
import { rosterPlayer } from "@/shared/roster/server";
import { category, dateOrNull, heightIn, num, planItems, text, workoutResults } from "@/prospect/forms";
import { GROUPS, type Group } from "@/prospect/publish";
import { addCamp, addHighlight, removeCamp, removeHighlight, updateCamp } from "@/prospect/server/extras";
import { ProspectError, addMetric, recordConsent, requestConsent, revokeConsent, saveProfile, saveSettings, setGroup, setMetricArchived, setPublished, setPublishedMetrics } from "@/prospect/server/profiles";
import { createGrant, revokeGrant } from "@/prospect/server/trainers";
import { createPlan, deletePlan, deleteWorkout, logWorkout, setPlanActive } from "@/prospect/server/training";

type Access = Awaited<ReturnType<typeof requirePermission>>;

/**
 * Check the permission, log the action, do the work, and come back to the
 * page. A problem the coach can fix comes back as a message on that page.
 */
async function act(teamId: string, permission: Permission, action: string, detail: Record<string, unknown>, back: string, work: (access: Access) => Promise<void>, done?: string): Promise<never> {
  let message = "";
  try {
    const access = await requirePermission(teamId, permission, action, detail);
    await work(access);
  } catch (err) {
    if (!(err instanceof ProspectError) && !(err instanceof NotAllowed)) throw err;
    message = err.message;
  }
  revalidatePath(`/t/${teamId}/prospect`, "layout");
  const [path, hash = ""] = back.split("#");
  const query = message ? `?e=${encodeURIComponent(message)}` : done ? `?ok=${encodeURIComponent(done)}` : "";
  redirect(`/t/${teamId}/prospect${path}${query}${hash ? `#${hash}` : ""}`);
}

// ---------- profile ----------
export async function saveProfileAction(teamId: string, playerId: string, fd: FormData) {
  await act(teamId, "prospect.edit", "prospect.profile_saved", { playerId }, `/${playerId}#basics`, () =>
    saveProfile(teamId, playerId, { displayName: text(fd, "displayName"), heightIn: heightIn(fd), weightLb: num(fd.get("weightLb")), bio: text(fd, "bio") }),
  );
}

// ---------- consent and publishing ----------
export async function requestConsentAction(teamId: string, playerId: string) {
  await act(teamId, "prospect.publish", "prospect.consent_requested", { playerId }, `/${playerId}#public`, async (access) => {
    const token = await requestConsent(teamId, playerId, access.user);
    // only the parent email a coach put on the roster: never one a player typed, so a player can't consent for himself
    const guardian = (await rosterPlayer(teamId, playerId))?.guardianEmail;
    if (guardian && emailConfigured())
      await sendEmail({
        to: guardian,
        subject: `${access.team.name}: your consent is needed for a recruiting profile`,
        text: [
          `${access.user.name} at ${access.team.name} would like to publish a recruiting profile for your child on RepWon.`,
          "",
          "Nothing is public until you say yes. The page below shows exactly what could be published and what never is, and you can withdraw your consent there at any time:",
          `${appBaseUrl()}/consent/${token}`,
        ].join("\n"),
      });
  });
}

export async function recordConsentAction(teamId: string, playerId: string, fd: FormData) {
  await act(teamId, "prospect.publish", "prospect.consent_recorded", { playerId, guardian: text(fd, "guardianName") }, `/${playerId}#public`, async (access) => {
    if (fd.get("held") !== "on") throw new ProspectError("Tick the box to confirm you hold the signed form.");
    await recordConsent(teamId, playerId, text(fd, "guardianName"), access.user);
  });
}

export async function revokeConsentAction(teamId: string, playerId: string) {
  await act(teamId, "prospect.publish", "prospect.consent_withdrawn", { playerId }, `/${playerId}#public`, (access) => revokeConsent(teamId, playerId, access.user.name));
}

export async function setPublishedAction(teamId: string, playerId: string, published: boolean) {
  await act(teamId, "prospect.publish", published ? "prospect.published" : "prospect.unpublished", { playerId }, `/${playerId}#public`, () => setPublished(teamId, playerId, published));
}

export async function setGroupAction(teamId: string, playerId: string, group: Group, on: boolean) {
  await act(teamId, "prospect.publish", "prospect.group_switched", { playerId, group, on }, `/${playerId}#public`, async () => {
    if (!GROUPS.includes(group)) return;
    await setGroup(teamId, playerId, group, on);
  });
}

export async function setPublishedMetricsAction(teamId: string, playerId: string, fd: FormData) {
  await act(teamId, "prospect.publish", "prospect.measurables_picked", { playerId }, `/${playerId}#public`, () => setPublishedMetrics(teamId, playerId, fd.getAll("metricId").map(String)));
}

// ---------- the team's public page and measurables ----------
export async function saveSettingsAction(teamId: string, fd: FormData) {
  await act(
    teamId,
    "prospect.publish",
    "prospect.page_saved",
    { publicOn: fd.get("publicOn") === "on" },
    "/settings",
    () => saveSettings(teamId, { schoolName: text(fd, "schoolName"), slug: text(fd, "slug"), colorPrimary: text(fd, "colorPrimary"), colorSecondary: text(fd, "colorSecondary"), publicOn: fd.get("publicOn") === "on" }),
    "Saved.",
  );
}

export async function addMetricAction(teamId: string, fd: FormData) {
  await act(teamId, "prospect.edit", "prospect.metric_added", { label: text(fd, "label") }, "/settings#measurables", () =>
    addMetric(teamId, { label: text(fd, "label"), unit: text(fd, "unit"), category: category(fd.get("category")), better: fd.get("better") === "lower" ? "lower" : "higher" }),
  );
}

export async function archiveMetricAction(teamId: string, metricId: string, archived: boolean) {
  await act(teamId, "prospect.edit", "prospect.metric_retired", { metricId, archived }, "/settings#measurables", () => setMetricArchived(teamId, metricId, archived));
}

// ---------- plans and workouts ----------
export async function createPlanAction(teamId: string, playerId: string, fd: FormData) {
  await act(teamId, "prospect.edit", "prospect.plan_saved", { playerId }, `/${playerId}#plans`, async (access) => {
    await createPlan(teamId, playerId, { kind: category(fd.get("kind")), name: text(fd, "name"), notes: text(fd, "notes"), items: planItems(fd), startsOn: dateOrNull(fd, "startsOn"), endsOn: dateOrNull(fd, "endsOn") }, access.user.id);
  });
}

export async function setPlanActiveAction(teamId: string, playerId: string, planId: string, active: boolean) {
  await act(teamId, "prospect.edit", "prospect.plan_changed", { playerId, planId, active }, `/${playerId}#plans`, () => setPlanActive(teamId, planId, active));
}

export async function deletePlanAction(teamId: string, playerId: string, planId: string) {
  await act(teamId, "prospect.edit", "prospect.plan_changed", { playerId, planId, deleted: true }, `/${playerId}#plans`, () => deletePlan(teamId, planId));
}

export async function logWorkoutAction(teamId: string, playerId: string, fd: FormData) {
  const kind = category(fd.get("kind"));
  let failed = "";
  try {
    const access = await requirePermission(teamId, "prospect.edit", "prospect.workout_logged", { playerId, by: "staff" });
    await logWorkout(teamId, playerId, { kind, performedOn: text(fd, "performedOn"), planId: text(fd, "planId") || null, notes: text(fd, "notes"), results: workoutResults(fd) }, { role: "staff", userId: access.user.id, name: access.user.name });
  } catch (err) {
    if (!(err instanceof ProspectError) && !(err instanceof NotAllowed)) throw err;
    failed = err.message;
  }
  revalidatePath(`/t/${teamId}/prospect`, "layout");
  redirect(failed ? `/t/${teamId}/prospect/${playerId}/log?kind=${kind}&e=${encodeURIComponent(failed)}` : `/t/${teamId}/prospect/${playerId}#workouts`);
}

export async function deleteWorkoutAction(teamId: string, playerId: string, workoutId: string) {
  await act(teamId, "prospect.edit", "prospect.workout_deleted", { playerId, workoutId }, `/${playerId}#workouts`, () => deleteWorkout(teamId, workoutId));
}

// ---------- trainers ----------
export async function createGrantAction(teamId: string, playerId: string, fd: FormData) {
  await act(teamId, "prospect.publish", "prospect.trainer_invited", { playerId, trainer: text(fd, "trainerName") }, `/${playerId}#trainers`, async (access) => {
    await createGrant(teamId, playerId, { trainerName: text(fd, "trainerName"), organization: text(fd, "organization"), scopes: fd.getAll("scope").map(String), canLog: fd.get("canLog") === "on", canVerify: fd.get("canVerify") === "on", expiresOn: dateOrNull(fd, "expiresOn") }, access.user.id);
  });
}

export async function revokeGrantAction(teamId: string, playerId: string, grantId: string) {
  await act(teamId, "prospect.publish", "prospect.trainer_revoked", { playerId, grantId }, `/${playerId}#trainers`, () => revokeGrant(teamId, grantId));
}

// ---------- highlights ----------
export async function addHighlightAction(teamId: string, playerId: string, fd: FormData) {
  await act(teamId, "prospect.edit", "prospect.highlight_added", { playerId }, `/${playerId}#highlights`, () => addHighlight(teamId, playerId, { title: text(fd, "title"), url: text(fd, "url") }));
}

export async function removeHighlightAction(teamId: string, playerId: string, highlightId: string) {
  await act(teamId, "prospect.edit", "prospect.highlight_removed", { playerId, highlightId }, `/${playerId}#highlights`, () => removeHighlight(teamId, highlightId));
}

// ---------- camps ----------
const campInput = (fd: FormData) => ({ name: text(fd, "name"), host: text(fd, "host"), startsOn: text(fd, "startsOn"), endsOn: dateOrNull(fd, "endsOn"), location: text(fd, "location"), registrationUrl: text(fd, "registrationUrl"), notes: text(fd, "notes") });

export async function addCampAction(teamId: string, fd: FormData) {
  await act(teamId, "prospect.edit", "prospect.camp_saved", { name: text(fd, "name") }, "/camps", () => addCamp(teamId, campInput(fd)));
}

export async function updateCampAction(teamId: string, campId: string, fd: FormData) {
  await act(teamId, "prospect.edit", "prospect.camp_saved", { campId }, "/camps", () => updateCamp(teamId, campId, campInput(fd)));
}

export async function removeCampAction(teamId: string, campId: string) {
  await act(teamId, "prospect.edit", "prospect.camp_removed", { campId }, "/camps", () => removeCamp(teamId, campId));
}
