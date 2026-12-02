/**
 * Pictures and short videos a coach uploads to teach concepts and signals.
 * Callers authorize first; every query is scoped by teamId.
 *
 * Files are private to the team. They show players, who are minors: nothing
 * here makes a public link, and the bytes are only ever served through
 * `/teach-media/[id]` after checking the viewer is on the team.
 */
import "server-only";
import { and, asc, eq, lt, sql } from "drizzle-orm";
import { db, type Db } from "@/db";
import { plays } from "@/db/schema";
import { teachMedia, topics } from "@/db/teach-schema";
import { MAX_TEACH_IMAGE_BYTES, MAX_TEACH_VIDEO_BYTES, UPLOAD_CHUNK_BYTES } from "@/domain/limits";
import { media } from "@/media/store";

export type TeachMedia = typeof teachMedia.$inferSelect;
const UUID = /^[0-9a-f-]{36}$/i;

const TYPES: Record<string, "image" | "video"> = {
  "image/jpeg": "image",
  "image/png": "image",
  "image/webp": "image",
  "video/mp4": "video",
  "video/webm": "video",
  "video/quicktime": "video",
};

/** Whether the first bytes really are the kind of file the browser said it was sending. */
export function looksLike(contentType: string, head: Uint8Array): boolean {
  const at = (i: number, ...bytes: number[]) => bytes.every((b, k) => head[i + k] === b);
  const ascii = (i: number, text: string) => [...text].every((ch, k) => head[i + k] === ch.charCodeAt(0));
  switch (contentType) {
    case "image/jpeg":
      return at(0, 0xff, 0xd8, 0xff);
    case "image/png":
      return at(0, 0x89, 0x50, 0x4e, 0x47);
    case "image/webp":
      return ascii(0, "RIFF") && ascii(8, "WEBP");
    case "video/mp4":
    case "video/quicktime":
      return ascii(4, "ftyp") || ascii(4, "moov") || ascii(4, "wide") || ascii(4, "free");
    case "video/webm":
      return at(0, 0x1a, 0x45, 0xdf, 0xa3);
    default:
      return false;
  }
}

const partKey = (teamId: string, id: string, index: number) => `${teamId}/teach-media/${id}/part-${String(index).padStart(3, "0")}`;

export interface NewMedia {
  title: string;
  caption: string;
  purpose: "concept" | "signal";
  topicId: string | null;
  /** the play this belongs to, when it was added from a play */
  playId?: string | null;
  contentType: string;
  bytes: number;
}

/** Start an upload: check what it is and how big, and make the record the pieces will hang on. */
export async function startTeachMedia(teamId: string, input: NewMedia, userId: string, database: Db = db): Promise<{ id: string; parts: number }> {
  const kind = TYPES[input.contentType];
  if (!kind) throw new Error("Use a JPEG, PNG or WebP picture, or an MP4, MOV or WebM video.");
  const limit = kind === "image" ? MAX_TEACH_IMAGE_BYTES : MAX_TEACH_VIDEO_BYTES;
  if (!Number.isFinite(input.bytes) || input.bytes <= 0) throw new Error("That file is empty.");
  if (input.bytes > limit) throw new Error(`That ${kind === "image" ? "picture" : "video"} is ${Math.round(input.bytes / 1024 / 1024)} MB. The limit is ${limit / 1024 / 1024} MB${kind === "video" ? "; trim it to a short clip" : ""}.`);
  const title = input.title.trim().slice(0, 80);
  if (!title) throw new Error("Give it a name.");
  if (input.purpose !== "concept" && input.purpose !== "signal") throw new Error("Say whether it teaches a concept or a signal.");
  let topicId: string | null = null;
  let playId: string | null = null;
  if (input.playId) {
    // added from a play: it must be one of this team's plays
    const [play] = UUID.test(input.playId) ? await database.select({ id: plays.id }).from(plays).where(and(eq(plays.teamId, teamId), eq(plays.id, input.playId))) : [];
    if (!play) throw new Error("Play not found.");
    playId = play.id;
  }
  if (input.purpose === "concept" && !playId) {
    if (!input.topicId || !UUID.test(input.topicId)) throw new Error("Pick the topic it teaches.");
    const [topic] = await database.select({ id: topics.id }).from(topics).where(and(eq(topics.teamId, teamId), eq(topics.id, input.topicId)));
    if (!topic) throw new Error("Topic not found.");
    topicId = topic.id;
  }
  // uploads that were started and abandoned (a closed tab, a dead connection) are cleared out
  const stale = await database
    .select({ id: teachMedia.id })
    .from(teachMedia)
    .where(and(eq(teachMedia.teamId, teamId), eq(teachMedia.status, "uploading"), lt(teachMedia.createdAt, new Date(Date.now() - 60 * 60 * 1000))));
  for (const old of stale) await deleteTeachMedia(teamId, old.id, database);
  const [last] = await database.select({ n: sql<number>`coalesce(max(${teachMedia.sort}), 0)::int` }).from(teachMedia).where(eq(teachMedia.teamId, teamId));
  const [row] = await database
    .insert(teachMedia)
    .values({ teamId, kind, purpose: input.purpose, title, caption: input.caption.trim().slice(0, 200), topicId, playId, contentType: input.contentType, bytes: input.bytes, sort: (last?.n ?? 0) + 1, createdBy: userId })
    .returning({ id: teachMedia.id });
  return { id: row!.id, parts: Math.ceil(input.bytes / UPLOAD_CHUNK_BYTES) };
}

async function uploading(teamId: string, id: string, database: Db): Promise<TeachMedia> {
  if (!UUID.test(id)) throw new Error("Upload not found.");
  const [row] = await database.select().from(teachMedia).where(and(eq(teachMedia.teamId, teamId), eq(teachMedia.id, id)));
  if (!row || row.status !== "uploading") throw new Error("Upload not found.");
  return row;
}

/** Store one piece. The first piece must really be the kind of file it claims to be. */
export async function putTeachMediaPart(teamId: string, id: string, index: number, bytes: Uint8Array, database: Db = db) {
  const row = await uploading(teamId, id, database);
  const expected = Math.ceil(row.bytes / UPLOAD_CHUNK_BYTES);
  if (!Number.isInteger(index) || index < 0 || index >= expected) throw new Error("Unexpected piece.");
  if (bytes.byteLength === 0 || bytes.byteLength > UPLOAD_CHUNK_BYTES) throw new Error("That piece is the wrong size.");
  if (index === 0 && !looksLike(row.contentType, bytes.subarray(0, 16))) {
    // refused: leave nothing behind
    await database.delete(teachMedia).where(and(eq(teachMedia.teamId, teamId), eq(teachMedia.id, id)));
    throw new Error("That file isn't the picture or video it says it is.");
  }
  await media().put(partKey(teamId, id, index), bytes, "application/octet-stream");
}

/** Every piece is in: check they add up, and make it visible. */
export async function finishTeachMedia(teamId: string, id: string, database: Db = db) {
  const row = await uploading(teamId, id, database);
  const parts = Math.ceil(row.bytes / UPLOAD_CHUNK_BYTES);
  let total = 0;
  for (let i = 0; i < parts; i++) {
    const part = await media().get(partKey(teamId, id, i));
    if (!part) throw new Error("A piece of the file didn't arrive. Try the upload again.");
    total += part.bytes.byteLength;
  }
  if (total !== row.bytes) throw new Error("The file didn't arrive whole. Try the upload again.");
  await database.update(teachMedia).set({ status: "ready", parts }).where(and(eq(teachMedia.teamId, teamId), eq(teachMedia.id, id)));
}

export async function deleteTeachMedia(teamId: string, id: string, database: Db = db) {
  if (!UUID.test(id)) return;
  const [row] = await database.delete(teachMedia).where(and(eq(teachMedia.teamId, teamId), eq(teachMedia.id, id))).returning();
  if (!row) return;
  const parts = Math.max(row.parts, Math.ceil(row.bytes / UPLOAD_CHUNK_BYTES));
  for (let i = 0; i < parts; i++) await media().remove(partKey(teamId, id, i));
}

/** Everything ready to show, oldest first. `topicId` narrows to one topic's pictures and videos. */
export async function listTeachMedia(teamId: string, filter: { purpose?: "concept" | "signal"; topicId?: string; playId?: string } = {}, database: Db = db) {
  const where = [eq(teachMedia.teamId, teamId), eq(teachMedia.status, "ready")];
  if (filter.purpose) where.push(eq(teachMedia.purpose, filter.purpose));
  if (filter.topicId) where.push(eq(teachMedia.topicId, filter.topicId));
  if (filter.playId) where.push(eq(teachMedia.playId, filter.playId));
  return database
    .select({ item: teachMedia, topic: topics.name, play: plays.name })
    .from(teachMedia)
    .leftJoin(topics, eq(topics.id, teachMedia.topicId))
    .leftJoin(plays, and(eq(plays.id, teachMedia.playId), eq(plays.teamId, teamId)))
    .where(and(...where))
    .orderBy(asc(teachMedia.sort));
}

export async function getTeachMedia(id: string, database: Db = db): Promise<TeachMedia | null> {
  if (!UUID.test(id)) return null;
  const [row] = await database.select().from(teachMedia).where(and(eq(teachMedia.id, id), eq(teachMedia.status, "ready")));
  return row ?? null;
}

/**
 * Bytes `start`..`end` (inclusive) of a stored file, never more than one
 * piece's worth, so a response always fits in one request to the host.
 */
export async function readTeachMedia(row: TeachMedia, start: number, end: number): Promise<{ bytes: Uint8Array; start: number; end: number }> {
  const from = Math.max(0, Math.min(start, row.bytes - 1));
  const index = Math.floor(from / UPLOAD_CHUNK_BYTES);
  const part = await media().get(partKey(row.teamId, row.id, index));
  if (!part) throw new Error("missing piece");
  const offset = from - index * UPLOAD_CHUNK_BYTES;
  const last = Math.min(end, row.bytes - 1, index * UPLOAD_CHUNK_BYTES + part.bytes.byteLength - 1);
  return { bytes: part.bytes.subarray(offset, last - index * UPLOAD_CHUNK_BYTES + 1), start: from, end: last };
}
