/**
 * What the public may read. Server only. Both functions go through
 * publish.ts, which decides: a profile that isn't published with consent is
 * indistinguishable from one that doesn't exist.
 */
import "server-only";
import { and, eq } from "drizzle-orm";
import { db, players, type Db } from "@/shared/db";
import { knowledgeGrades } from "@/shared/grades/server";
import { formatHeight } from "../metrics";
import { currentConsent, isPublic, publicProfile, type PublicCard, type PublicProfile } from "../publish";
import { prospectProfiles, prospectSettings } from "../db/schema";
import { listHighlights } from "./extras";
import { listConsents, listProfiles, type Settings } from "./profiles";
import { metricSeries } from "./training";

export async function settingsBySlug(slug: string, database: Db = db): Promise<Settings | null> {
  if (!/^[a-z0-9-]{3,48}$/.test(slug)) return null;
  const [row] = await database.select().from(prospectSettings).where(eq(prospectSettings.slug, slug));
  return row?.publicOn ? row : null;
}

/** The team's players page: a card for each published profile, basics only. */
export async function publicCards(settings: Settings, database: Db = db): Promise<PublicCard[]> {
  const rows = await listProfiles(settings.teamId, database);
  return rows
    .filter((r) => r.profile && isPublic({ state: r.profile, consent: r.consent, publicOn: settings.publicOn, playerActive: r.player.active }))
    .map((r) => ({
      token: r.profile!.token,
      name: r.profile!.displayName.trim() || r.player.name,
      jersey: r.player.jersey,
      positions: r.player.positions,
      gradYear: r.profile!.gradYear,
      height: formatHeight(r.profile!.heightIn),
      weightLb: r.profile!.weightLb,
    }));
}

/** One player's public profile, or null when it isn't public. */
export async function publicProfileByToken(settings: Settings, token: string, database: Db = db): Promise<PublicProfile | null> {
  if (!/^[A-Za-z0-9_-]{16,64}$/.test(token)) return null;
  const [row] = await database
    .select({ profile: prospectProfiles, player: players })
    .from(prospectProfiles)
    .innerJoin(players, and(eq(players.id, prospectProfiles.playerId), eq(players.teamId, prospectProfiles.teamId)))
    .where(and(eq(prospectProfiles.teamId, settings.teamId), eq(prospectProfiles.token, token)));
  if (!row) return null;
  const teamId = settings.teamId;
  const playerId = row.player.id;
  const consent = currentConsent(await listConsents(teamId, playerId, database));
  // decide first, load the rest only for a profile that is public
  if (!isPublic({ state: row.profile, consent, publicOn: settings.publicOn, playerActive: row.player.active })) return null;
  const [series, grades, highlights] = await Promise.all([
    row.profile.showMeasurables ? metricSeries(teamId, playerId, undefined, database) : [],
    row.profile.showGrades ? knowledgeGrades(teamId, playerId, database) : { playbook: null, concepts: null },
    row.profile.showHighlights ? listHighlights(teamId, playerId, database) : [],
  ]);
  return publicProfile({ publicOn: settings.publicOn, school: settings.schoolName, player: row.player, profile: row.profile, consent, series, grades, highlights });
}
