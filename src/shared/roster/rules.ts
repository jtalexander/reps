/**
 * The roster's rules, pure (no database). The roster says who a player is and
 * nothing more: first name and last initial, jersey number, positions, active.
 * Each product keeps its own data about a player in its own tables, keyed by the
 * player's id. Never add a product's column to the roster.
 *
 * Positions are the letters the team's plays and formations use (QB, X, Z, H,
 * M, FS...), the same strings as the player ids in a play. Install quizzes a
 * player on his letters; Breakdown turns a jersey number read on film into
 * letters to tell lookalike formations apart.
 */

export const NAME_MAX = 40;
export const POSITIONS_MAX = 4;
export const LINES_MAX = 120;

export interface RosterRow {
  id: string;
  name: string;
  jersey: string | null;
  positions: string[];
  active?: boolean;
}

export interface NewPlayer {
  name: string;
  jersey: string | null;
  positions: string[];
}

export const cleanName = (raw: string) => raw.replace(/\s+/g, " ").trim().slice(0, NAME_MAX);

/** "12", "#12", " 7 " -> "12", "12", "7". "0" and "00" are different numbers. Anything else is no number. */
export function cleanJersey(raw: string | null | undefined): string | null {
  const n = (raw ?? "").trim().replace(/^#/, "");
  return /^\d{1,2}$/.test(n) ? n : null;
}

/** "x z", "X/Z", "QB, RB" -> ["X", "Z"], ["X", "Z"], ["QB", "RB"]. Upper case, no repeats, at most four. */
export function cleanPositions(raw: string): string[] {
  const out: string[] = [];
  for (const p of raw.split(/[\s,/]+/)) {
    const pos = p.trim().toUpperCase().slice(0, 6);
    if (pos && !out.includes(pos)) out.push(pos);
  }
  return out.slice(0, POSITIONS_MAX);
}

/**
 * One player per line: name, an optional jersey number, a comma, then positions.
 * "Sam K 7, QB" · "Jayden R #12, X Z" · "Marcus T, RB, FB" · "Ty B 00"
 */
export function parseRosterLines(text: string): NewPlayer[] {
  return text
    .split(/\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .slice(0, LINES_MAX)
    .map((line) => {
      const comma = line.indexOf(",");
      const head = comma < 0 ? line : line.slice(0, comma);
      const m = head.trim().match(/^(.*?)(?:\s+#?(\d{1,2}))?$/);
      return {
        name: cleanName(m?.[1] || head) || "Player",
        jersey: cleanJersey(m?.[2]),
        positions: comma < 0 ? [] : cleanPositions(line.slice(comma + 1)),
      };
    });
}

export type RosterProblem =
  | { kind: "shared_number"; number: string; players: Array<{ id: string; name: string }> }
  | { kind: "no_number"; players: Array<{ id: string; name: string }> }
  | { kind: "unknown_position"; player: { id: string; name: string }; positions: string[] };

/**
 * What to fix so film can name players: two active players in one number, players
 * with no number, and positions no play or formation of the team uses. Pass
 * `knownPositions` empty to skip the last check (a team with nothing drawn yet).
 */
export function rosterProblems(rows: RosterRow[], knownPositions: Iterable<string> = []): RosterProblem[] {
  const active = rows.filter((r) => r.active !== false);
  const who = (r: RosterRow) => ({ id: r.id, name: r.name });
  const out: RosterProblem[] = [];

  const byNumber = new Map<string, RosterRow[]>();
  for (const r of active) {
    const n = cleanJersey(r.jersey);
    if (n) byNumber.set(n, [...(byNumber.get(n) ?? []), r]);
  }
  for (const [number, rs] of [...byNumber].sort((a, b) => Number(a[0]) - Number(b[0]) || a[0].length - b[0].length)) {
    if (rs.length > 1) out.push({ kind: "shared_number", number, players: rs.map(who) });
  }

  const missing = active.filter((r) => !cleanJersey(r.jersey));
  if (missing.length) out.push({ kind: "no_number", players: missing.map(who) });

  const known = new Set([...knownPositions].map((p) => p.trim().toUpperCase()));
  if (known.size) {
    for (const r of active) {
      const unknown = r.positions.filter((p) => !known.has(p.trim().toUpperCase()));
      if (unknown.length) out.push({ kind: "unknown_position", player: who(r), positions: unknown });
    }
  }
  return out;
}

/**
 * Who a jersey number could be: the positions the roster gives every active
 * player wearing it. Two players sharing a number share the answer, so it stays
 * honest rather than picking one.
 */
export function positionsByJersey(roster: Array<{ jersey: string | null; positions: string[]; active?: boolean }>): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const p of roster) {
    const n = cleanJersey(p.jersey);
    if (!n || p.active === false) continue;
    const have = out.get(n) ?? [];
    for (const pos of p.positions) if (!have.some((h) => h.toUpperCase() === pos.toUpperCase())) have.push(pos);
    out.set(n, have);
  }
  return out;
}
