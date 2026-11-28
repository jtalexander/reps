/** Highlight reel links and the team's camp list. Server only; every query filters by team. */
import "server-only";
import { and, asc, eq } from "drizzle-orm";
import { db, players, type Db } from "@/shared/db";
import { highlightUrl, webUrl } from "../links";
import { prospectCamps, prospectHighlights } from "../db/schema";
import { ProspectError, isId } from "./profiles";

export type Highlight = typeof prospectHighlights.$inferSelect;
export type Camp = typeof prospectCamps.$inferSelect;

export async function listHighlights(teamId: string, playerId: string, database: Db = db): Promise<Highlight[]> {
  if (!isId(playerId)) return [];
  return database
    .select()
    .from(prospectHighlights)
    .where(and(eq(prospectHighlights.teamId, teamId), eq(prospectHighlights.playerId, playerId)))
    .orderBy(asc(prospectHighlights.sort), asc(prospectHighlights.createdAt));
}

/** Add a link to a reel on Hudl. Links only: nothing is fetched or embedded. */
export async function addHighlight(teamId: string, playerId: string, input: { title: string; url: string }, database: Db = db) {
  const [player] = isId(playerId)
    ? await database
        .select({ id: players.id })
        .from(players)
        .where(and(eq(players.teamId, teamId), eq(players.id, playerId)))
    : [];
  if (!player) throw new ProspectError("That player isn't on this team.");
  const url = highlightUrl(input.url);
  if (!url) throw new ProspectError("Paste a link to the reel on Hudl (it starts with hudl.com).");
  const existing = await listHighlights(teamId, playerId, database);
  if (existing.length >= 12) throw new ProspectError("That's the most reels a profile holds. Remove one first.");
  await database.insert(prospectHighlights).values({ teamId, playerId, title: input.title.trim().slice(0, 80) || "Highlights", url, sort: existing.length });
}

export async function removeHighlight(teamId: string, highlightId: string, database: Db = db) {
  if (!isId(highlightId)) return;
  await database.delete(prospectHighlights).where(and(eq(prospectHighlights.teamId, teamId), eq(prospectHighlights.id, highlightId)));
}

export interface CampInput {
  name: string;
  host: string;
  startsOn: string;
  endsOn: string | null;
  location: string;
  registrationUrl: string;
  notes: string;
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;

function cleanCamp(input: CampInput) {
  const name = input.name.trim().slice(0, 100);
  if (!name) throw new ProspectError("Give the camp a name.");
  if (!DATE.test(input.startsOn) || Number.isNaN(Date.parse(input.startsOn))) throw new ProspectError("Pick the day the camp starts.");
  const endsOn = input.endsOn && DATE.test(input.endsOn) && input.endsOn >= input.startsOn ? input.endsOn : null;
  const link = input.registrationUrl.trim();
  const registrationUrl = link ? webUrl(link) : "";
  if (registrationUrl === null) throw new ProspectError("That registration link doesn't look like a web address.");
  return { name, host: input.host.trim().slice(0, 100), startsOn: input.startsOn, endsOn, location: input.location.trim().slice(0, 120), registrationUrl, notes: input.notes.trim().slice(0, 600) };
}

export async function addCamp(teamId: string, input: CampInput, database: Db = db) {
  await database.insert(prospectCamps).values({ teamId, ...cleanCamp(input) });
}

export async function updateCamp(teamId: string, campId: string, input: CampInput, database: Db = db) {
  if (!isId(campId)) return;
  await database
    .update(prospectCamps)
    .set(cleanCamp(input))
    .where(and(eq(prospectCamps.teamId, teamId), eq(prospectCamps.id, campId)));
}

export async function removeCamp(teamId: string, campId: string, database: Db = db) {
  if (!isId(campId)) return;
  await database.delete(prospectCamps).where(and(eq(prospectCamps.teamId, teamId), eq(prospectCamps.id, campId)));
}

/** The team's camps in date order; `from` drops the ones already over. */
export async function listCamps(teamId: string, from?: string, database: Db = db): Promise<Camp[]> {
  const rows = await database.select().from(prospectCamps).where(eq(prospectCamps.teamId, teamId)).orderBy(asc(prospectCamps.startsOn));
  return from ? rows.filter((c) => (c.endsOn ?? c.startsOn) >= from) : rows;
}
