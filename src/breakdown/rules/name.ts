/**
 * Plain names for an opponent's formation and play when nothing in our own
 * playbook looks like it. A scout team runs cards faster when every card has
 * a familiar name, so our words come first (matched elsewhere, from our
 * playbook and naming rules); these are the fallback, built from common
 * football terms, and the coach can always change them.
 */
import type { PlayData } from "@/shared/football";
import { isLineman } from "@/shared/football";
import { readFormation, type FormationRead } from "./formation";

/** A common name for a formation from its shape: "GUN TRIPS", "I PRO", "EMPTY DOUBLES". */
export function genericFormation(read: FormationRead): { formation: string; dir: "RIGHT" | "LEFT" } {
  const tightEnds = read.players.filter((p) => p.role === "tight_end").length;
  const [big, small] = read.shape.split("x").map(Number) as [number, number];
  const twoBack = read.backs === "i" || read.backs === "split" || read.backs.startsWith("offset_i") || read.backs.startsWith("two_");

  let base: string;
  if (big === 4) base = "QUADS";
  else if (big === 3 && small === 2) base = "TRIPS";
  else if (big === 3) base = "TRIPS";
  else if (big === 2 && small === 2) base = "DOUBLES";
  else if (big === 2 && small === 1) base = tightEnds ? "PRO" : "TWINS";
  else if (big === 1 && small === 1) base = tightEnds >= 2 ? "DOUBLE TIGHT" : "TIGHT";
  else base = read.shape.toUpperCase();

  const backs = read.backs === "empty" ? "EMPTY" : read.backs === "three" ? "WISHBONE" : read.backs === "i" ? "I" : read.backs === "split" ? "SPLIT" : read.backs.startsWith("offset_i") ? "OFFSET I" : twoBack ? "TWO BACK" : "";
  const qb = read.qb === "gun" ? "GUN" : read.qb === "pistol" ? "PISTOL" : "";
  // "WISHBONE" and "I" say enough about a tight two-receiver set
  const words = [qb, backs, (backs === "WISHBONE" || backs === "I") && base === "TIGHT" ? "" : base].filter(Boolean);
  return { formation: words.join(" "), dir: read.strength === "left" ? "LEFT" : "RIGHT" };
}

/** The formation's plain name straight from a drawn play's players. */
export function genericFormationOf(play: Pick<PlayData, "players">): { formation: string; dir: "RIGHT" | "LEFT" } | null {
  if (play.players.length < 7) return null;
  return genericFormation(readFormation(play.players.map((p) => ({ x: p.x, y: p.y }))));
}

const VERTICAL = new Set(["go", "seam", "fade", "streak", "vertical"]);

/** A plain name for what was drawn: the run's direction, or the routes outside in. Null when nothing is drawn yet. */
export function genericPlay(play: Pick<PlayData, "players">): { play: string; playDir: "" | "RIGHT" | "LEFT" } | null {
  const carrier = play.players.find((p) => p.assignment_type === "carry" && p.path && p.path.length > 1);
  if (carrier) {
    const end = carrier.x + carrier.path!.at(-1)![0];
    const who = carrier.id === "QB" ? "QB " : "";
    return { play: `${who}${Math.abs(end) <= 3 ? "INSIDE RUN" : "OUTSIDE RUN"}`, playDir: end >= 0 ? "RIGHT" : "LEFT" };
  }
  const routes = play.players
    .filter((p) => !isLineman(p.id) && p.route && p.route.name && p.route.name !== "unknown" && p.route.name !== "custom")
    .sort((a, b) => Math.abs(b.x) - Math.abs(a.x));
  if (!routes.length) return null;
  const names = routes.map((p) => p.route!.name.toLowerCase());
  if (names.filter((n) => VERTICAL.has(n)).length >= 3) return { play: "VERTICALS", playDir: "" };
  // the side with more routes, outside in, each route once
  const right = routes.filter((p) => p.x > 0);
  const left = routes.filter((p) => p.x <= 0);
  const side = right.length >= left.length ? right : left;
  const distinct = [...new Set(side.map((p) => p.route!.name.toUpperCase().replace(/_/g, " ")))].slice(0, 3);
  return { play: distinct.join("-"), playDir: "" };
}
