/**
 * Serves a teaching picture or video to the team it belongs to: its coaches
 * and its signed-in players, nobody else. Video is sent in ranges of at most
 * one stored piece, which is how a browser asks for it anyway.
 */
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { teamCoaches } from "@/db/schema";
import { currentPlayer } from "@/server/player-session";
import { getTeachMedia, readTeachMedia } from "@/server/teach-media";
import { getSessionUser } from "@/server/teams";

const gone = () => new Response("Not found", { status: 404 });

export async function GET(req: Request, ctx: RouteContext<"/teach-media/[id]">) {
  const { id } = await ctx.params;
  const row = await getTeachMedia(id);
  if (!row) return gone();

  let allowed = false;
  const user = await getSessionUser();
  if (user) {
    const [coach] = await db
      .select()
      .from(teamCoaches)
      .where(and(eq(teamCoaches.teamId, row.teamId), eq(teamCoaches.userId, user.id)));
    allowed = Boolean(coach);
  }
  if (!allowed) allowed = (await currentPlayer())?.team.id === row.teamId;
  if (!allowed) return gone();

  const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.get("range") ?? "");
  const start = range?.[1] ? Number(range[1]) : 0;
  const end = range?.[2] ? Number(range[2]) : row.bytes - 1;
  if (start >= row.bytes || start > end) return new Response(null, { status: 416, headers: { "content-range": `bytes */${row.bytes}` } });

  const piece = await readTeachMedia(row, start, end).catch(() => null);
  if (!piece) return gone();
  const whole = piece.start === 0 && piece.end === row.bytes - 1;
  return new Response(Buffer.from(piece.bytes), {
    status: whole && !range ? 200 : 206,
    headers: {
      "content-type": row.contentType,
      "content-length": String(piece.bytes.byteLength),
      "accept-ranges": "bytes",
      ...(whole && !range ? {} : { "content-range": `bytes ${piece.start}-${piece.end}/${row.bytes}` }),
      // private: a player's or coach's browser may keep it, a shared cache may not
      "cache-control": "private, max-age=3600",
      "x-content-type-options": "nosniff",
    },
  });
}
