/**
 * Prospect profiles: the team's page settings, measurables, each player's
 * profile, guardian consent and publishing. Server only. Every function takes
 * the team id and every query filters by it.
 */
import "server-only";
import { randomBytes } from "node:crypto";
import { and, asc, desc, eq, inArray } from "drizzle-orm";
import { db, players, teams, type Db } from "@/shared/db";
import { cleanSlug } from "../links";
import { metricKey, presetFor, type Better, type Category } from "../metrics";
import { GROUP_FIELD, currentConsent, publishBlocker, type Group } from "../publish";
import { cleanColor } from "../theme";
import { prospectConsents, prospectMetrics, prospectProfiles, prospectSettings } from "../db/schema";

export type Settings = typeof prospectSettings.$inferSelect;
export type Metric = typeof prospectMetrics.$inferSelect;
export type Profile = typeof prospectProfiles.$inferSelect;
export type Consent = typeof prospectConsents.$inferSelect;

/** Thrown with words that can be shown to the coach as they are. */
export class ProspectError extends Error {}

const secret = (bytes = 18) => randomBytes(bytes).toString("base64url");
const UUID = /^[0-9a-f-]{36}$/i;
export const isId = (v: unknown): v is string => typeof v === "string" && UUID.test(v);

// ---------- the team's page ----------

/** The team's Prospect settings, made on first use with its sport's measurables. */
export async function getSettings(teamId: string, database: Db = db): Promise<Settings> {
  const [found] = await database.select().from(prospectSettings).where(eq(prospectSettings.teamId, teamId));
  if (found) return found;
  const [team] = await database.select({ name: teams.name }).from(teams).where(eq(teams.id, teamId));
  if (!team) throw new ProspectError("That team doesn't exist.");
  // a readable address that can't collide: the name plus a few random characters
  const slug = `${cleanSlug(team.name) || "team"}-${secret(3).toLowerCase().replace(/[^a-z0-9]/g, "x")}`;
  await database.insert(prospectSettings).values({ teamId, slug, schoolName: team.name }).onConflictDoNothing();
  const [made] = await database.select().from(prospectSettings).where(eq(prospectSettings.teamId, teamId));
  await seedMetrics(teamId, made!.sport, database);
  return made!;
}

async function seedMetrics(teamId: string, sport: string, database: Db) {
  const rows = presetFor(sport).map((m, i) => ({ teamId, ...m, sort: i }));
  if (rows.length) await database.insert(prospectMetrics).values(rows).onConflictDoNothing();
}

export async function saveSettings(teamId: string, input: { schoolName: string; slug: string; colorPrimary: string; colorSecondary: string; publicOn: boolean }, database: Db = db) {
  const current = await getSettings(teamId, database);
  const slug = cleanSlug(input.slug);
  if (slug.length < 3) throw new ProspectError("The page address needs at least 3 letters or numbers.");
  if (slug !== current.slug) {
    const [taken] = await database.select({ teamId: prospectSettings.teamId }).from(prospectSettings).where(eq(prospectSettings.slug, slug));
    if (taken) throw new ProspectError("Another team already uses that page address. Try a different one.");
  }
  await database
    .update(prospectSettings)
    .set({
      slug,
      schoolName: input.schoolName.trim().slice(0, 80),
      colorPrimary: cleanColor(input.colorPrimary, current.colorPrimary),
      colorSecondary: cleanColor(input.colorSecondary, current.colorSecondary),
      publicOn: input.publicOn,
    })
    .where(eq(prospectSettings.teamId, teamId));
}

// ---------- measurables ----------

export async function listMetrics(teamId: string, opts: { archived?: boolean } = {}, database: Db = db): Promise<Metric[]> {
  await getSettings(teamId, database);
  const rows = await database.select().from(prospectMetrics).where(eq(prospectMetrics.teamId, teamId)).orderBy(asc(prospectMetrics.sort), asc(prospectMetrics.label));
  return opts.archived ? rows : rows.filter((m) => !m.archived);
}

export async function addMetric(teamId: string, input: { label: string; unit: string; category: Category; better: Better }, database: Db = db) {
  const label = input.label.trim().slice(0, 40);
  const key = metricKey(label);
  if (!key) throw new ProspectError("Give the measurable a name.");
  const existing = await listMetrics(teamId, { archived: true }, database);
  if (existing.some((m) => m.key === key)) throw new ProspectError("The team already has a measurable with that name.");
  await database.insert(prospectMetrics).values({ teamId, key, label, unit: input.unit.trim().slice(0, 12), category: input.category, better: input.better, sort: existing.length });
}

export async function setMetricArchived(teamId: string, metricId: string, archived: boolean, database: Db = db) {
  await database
    .update(prospectMetrics)
    .set({ archived })
    .where(and(eq(prospectMetrics.teamId, teamId), eq(prospectMetrics.id, metricId)));
}

// ---------- profiles ----------

/** The player's profile row, made on first use. Null when the player isn't on this team. */
export async function ensureProfile(teamId: string, playerId: string, database: Db = db): Promise<Profile | null> {
  if (!isId(playerId)) return null;
  const [player] = await database
    .select({ id: players.id })
    .from(players)
    .where(and(eq(players.teamId, teamId), eq(players.id, playerId)));
  if (!player) return null;
  await database.insert(prospectProfiles).values({ playerId, teamId, token: secret() }).onConflictDoNothing();
  const [row] = await database
    .select()
    .from(prospectProfiles)
    .where(and(eq(prospectProfiles.teamId, teamId), eq(prospectProfiles.playerId, playerId)));
  return row ?? null;
}

export async function saveProfile(teamId: string, playerId: string, input: { displayName: string; gradYear: number | null; heightIn: number | null; weightLb: number | null; bio: string }, database: Db = db) {
  if (!(await ensureProfile(teamId, playerId, database))) throw new ProspectError("That player isn't on this team.");
  const within = (n: number | null, lo: number, hi: number) => (n !== null && Number.isFinite(n) && n >= lo && n <= hi ? Math.round(n) : null);
  await database
    .update(prospectProfiles)
    .set({
      displayName: input.displayName.trim().slice(0, 60),
      gradYear: within(input.gradYear, 2000, 2100),
      heightIn: within(input.heightIn, 36, 96),
      weightLb: within(input.weightLb, 50, 500),
      bio: input.bio.trim().slice(0, 600),
    })
    .where(and(eq(prospectProfiles.teamId, teamId), eq(prospectProfiles.playerId, playerId)));
}

/** Every active player with their profile and consent, for the staff's list. */
export async function listProfiles(teamId: string, database: Db = db) {
  const roster = await database
    .select()
    .from(players)
    .where(and(eq(players.teamId, teamId), eq(players.active, true)))
    .orderBy(asc(players.name));
  const profiles = await database.select().from(prospectProfiles).where(eq(prospectProfiles.teamId, teamId));
  const consents = await consentsByPlayer(teamId, database);
  return roster.map((player) => ({
    player,
    profile: profiles.find((p) => p.playerId === player.id) ?? null,
    consent: currentConsent(consents.get(player.id) ?? []),
  }));
}

// ---------- consent ----------

async function consentsByPlayer(teamId: string, database: Db, playerId?: string) {
  const rows = await database
    .select()
    .from(prospectConsents)
    .where(playerId ? and(eq(prospectConsents.teamId, teamId), eq(prospectConsents.playerId, playerId)) : eq(prospectConsents.teamId, teamId))
    .orderBy(desc(prospectConsents.requestedAt));
  const map = new Map<string, Consent[]>();
  for (const r of rows) map.set(r.playerId, [...(map.get(r.playerId) ?? []), r]);
  return map;
}

/** A player's consent records, newest first. */
export async function listConsents(teamId: string, playerId: string, database: Db = db): Promise<Consent[]> {
  if (!isId(playerId)) return [];
  return (await consentsByPlayer(teamId, database, playerId)).get(playerId) ?? [];
}

export interface Staff {
  id: string;
  name: string;
}

/** A coach records that they hold a signed consent form from the named parent or guardian. */
export async function recordConsent(teamId: string, playerId: string, guardianName: string, by: Staff, database: Db = db) {
  const name = guardianName.trim().slice(0, 80);
  if (name.length < 3) throw new ProspectError("Type the parent or guardian's full name as it is on the signed form.");
  if (!(await ensureProfile(teamId, playerId, database))) throw new ProspectError("That player isn't on this team.");
  await database.insert(prospectConsents).values({ teamId, playerId, method: "recorded_by_staff", guardianName: name, requestedBy: by.id, requestedByName: by.name, grantedAt: new Date() });
}

/** Start a consent request the guardian answers themselves. Returns the secret for their link. */
export async function requestConsent(teamId: string, playerId: string, by: Staff, database: Db = db): Promise<string> {
  if (!(await ensureProfile(teamId, playerId, database))) throw new ProspectError("That player isn't on this team.");
  const token = secret(24);
  await database.insert(prospectConsents).values({ teamId, playerId, method: "guardian_link", token, requestedBy: by.id, requestedByName: by.name });
  return token;
}

/** What a guardian's link refers to: the request, the player and the team. */
export async function consentByToken(token: string, database: Db = db) {
  if (!/^[A-Za-z0-9_-]{20,64}$/.test(token)) return null;
  const [row] = await database
    .select({ consent: prospectConsents, playerName: players.name, teamName: teams.name, displayName: prospectProfiles.displayName, school: prospectSettings.schoolName })
    .from(prospectConsents)
    .innerJoin(players, and(eq(players.id, prospectConsents.playerId), eq(players.teamId, prospectConsents.teamId)))
    .innerJoin(teams, eq(teams.id, prospectConsents.teamId))
    .leftJoin(prospectProfiles, eq(prospectProfiles.playerId, prospectConsents.playerId))
    .leftJoin(prospectSettings, eq(prospectSettings.teamId, prospectConsents.teamId))
    .where(eq(prospectConsents.token, token));
  return row ?? null;
}

/** The guardian says yes through their link. */
export async function grantConsentByToken(token: string, guardianName: string, database: Db = db): Promise<boolean> {
  const name = guardianName.trim().slice(0, 80);
  const found = await consentByToken(token, database);
  if (!found || found.consent.revokedAt || name.length < 3) return false;
  if (found.consent.grantedAt) return true;
  await database.update(prospectConsents).set({ grantedAt: new Date(), guardianName: name }).where(eq(prospectConsents.id, found.consent.id));
  return true;
}

/**
 * Withdraw every live consent for the player and take the profile down in
 * the same step: a profile is never left public without consent behind it.
 */
export async function revokeConsent(teamId: string, playerId: string, by: string, database: Db = db) {
  if (!isId(playerId)) return;
  await database.transaction(async (tx) => {
    const rows = await tx
      .select({ id: prospectConsents.id, grantedAt: prospectConsents.grantedAt, revokedAt: prospectConsents.revokedAt })
      .from(prospectConsents)
      .where(and(eq(prospectConsents.teamId, teamId), eq(prospectConsents.playerId, playerId)));
    const live = rows.filter((r) => !r.revokedAt).map((r) => r.id);
    if (live.length) await tx.update(prospectConsents).set({ revokedAt: new Date(), revokedBy: by.slice(0, 80) }).where(inArray(prospectConsents.id, live));
    await tx
      .update(prospectProfiles)
      .set({ published: false })
      .where(and(eq(prospectProfiles.teamId, teamId), eq(prospectProfiles.playerId, playerId)));
  });
}

/** The guardian withdraws through the same link they consented with. */
export async function revokeConsentByToken(token: string, database: Db = db): Promise<boolean> {
  const found = await consentByToken(token, database);
  if (!found) return false;
  await revokeConsent(found.consent.teamId, found.consent.playerId, "guardian", database);
  return true;
}

// ---------- publishing ----------

/**
 * Publish or unpublish the profile. Publishing is refused without a live
 * consent; taking a profile down always works.
 */
export async function setPublished(teamId: string, playerId: string, published: boolean, database: Db = db) {
  const profile = await ensureProfile(teamId, playerId, database);
  if (!profile) throw new ProspectError("That player isn't on this team.");
  if (published) {
    const [player] = await database
      .select({ active: players.active })
      .from(players)
      .where(and(eq(players.teamId, teamId), eq(players.id, playerId)));
    const settings = await getSettings(teamId, database);
    const blocker = publishBlocker({ consent: currentConsent(await listConsents(teamId, playerId, database)), publicOn: settings.publicOn, playerActive: Boolean(player?.active) });
    if (blocker) throw new ProspectError(blocker);
  }
  await database
    .update(prospectProfiles)
    .set({ published })
    .where(and(eq(prospectProfiles.teamId, teamId), eq(prospectProfiles.playerId, playerId)));
}

/**
 * Switch one group (measurables, grades, highlights) on or off. A coach can
 * set these up before consent arrives: a switch shows nothing by itself,
 * because the profile is only public once published with consent.
 */
export async function setGroup(teamId: string, playerId: string, group: Group, on: boolean, database: Db = db) {
  const profile = await ensureProfile(teamId, playerId, database);
  if (!profile) throw new ProspectError("That player isn't on this team.");
  await database
    .update(prospectProfiles)
    .set({ [GROUP_FIELD[group]]: on })
    .where(and(eq(prospectProfiles.teamId, teamId), eq(prospectProfiles.playerId, playerId)));
}

/** Which measurables appear on the public profile. Only the team's own metric ids are kept. */
export async function setPublishedMetrics(teamId: string, playerId: string, metricIds: string[], database: Db = db) {
  if (!(await ensureProfile(teamId, playerId, database))) throw new ProspectError("That player isn't on this team.");
  const own = new Set((await listMetrics(teamId, { archived: true }, database)).map((m) => m.id));
  await database
    .update(prospectProfiles)
    .set({ publishedMetricIds: [...new Set(metricIds.filter((id) => own.has(id)))] })
    .where(and(eq(prospectProfiles.teamId, teamId), eq(prospectProfiles.playerId, playerId)));
}
