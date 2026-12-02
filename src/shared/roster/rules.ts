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

import { looksLikeEmail, normalizeEmail } from "@/shared/accounts/rules";

export const NAME_MAX = 40;
export const POSITIONS_MAX = 4;
/** Players read from one paste or one file; a program with 150 freshmen fits, and anything past it is reported, never dropped quietly. */
export const LINES_MAX = 500;

export interface RosterRow {
  id: string;
  name: string;
  jersey: string | null;
  positions: string[];
  active?: boolean;
  classYear?: number | null;
  /** the parent email on the roster (null: none yet; undefined: not loaded, so not checked) */
  guardianEmail?: string | null;
}

export interface NewPlayer {
  name: string;
  jersey: string | null;
  positions: string[];
  /** graduation year; the grade is worked out from it (gradeOf) */
  classYear?: number | null;
  /** the parent or guardian's email, from a coach or the school's file; never the player's own */
  guardianEmail?: string | null;
}

export const cleanName = (raw: string) => raw.replace(/\s+/g, " ").trim().slice(0, NAME_MAX);

/** A parent or guardian's email, lower case; the first good one when a cell holds two ("a@x.org; b@y.org"). Null when there is none. */
export function cleanGuardianEmail(raw: string | null | undefined): string | null {
  for (const part of (raw ?? "").split(/[;,\s]+/)) if (looksLikeEmail(part)) return normalizeEmail(part);
  return null;
}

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
/** How many lines a paste has past LINES_MAX (they are left out, and the coach is told). */
export const linesPastLimit = (text: string) => Math.max(0, text.split(/\n/).filter((l) => l.trim()).length - LINES_MAX);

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
  | { kind: "no_guardian"; players: Array<{ id: string; name: string }> }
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
  if (active.some((r) => r.guardianEmail !== undefined)) {
    const noParent = active.filter((r) => !r.guardianEmail);
    if (noParent.length) out.push({ kind: "no_guardian", players: noParent.map(who) });
  }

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

// ---------- grade and class year ----------
// The roster stores the graduation year, never the grade, so nothing has to be
// changed each year: the grade moves up by itself when the school year turns
// over on July 1.

/** The calendar year the current school year ends in: 2027 from July 2026 to June 2027. */
export function schoolYearEnd(today: Date): number {
  return today.getUTCMonth() >= 6 ? today.getUTCFullYear() + 1 : today.getUTCFullYear();
}

/** The grade in the school year ending in `yearEnd` (13 and up: graduated; 0: kindergarten). */
export const gradeIn = (classYear: number, yearEnd: number) => 12 - (classYear - yearEnd);
export const gradeOf = (classYear: number | null | undefined, today: Date): number | null => (classYear ? gradeIn(classYear, schoolYearEnd(today)) : null);

const ordinal = (n: number) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? "th" : (["th", "st", "nd", "rd"][n % 10] ?? "th")}`;

/** "7th", "K", "Graduated", or "" when the class year isn't set. */
export function gradeLabel(grade: number | null): string {
  if (grade === null) return "";
  if (grade > 12) return "Graduated";
  if (grade === 0) return "K";
  if (grade < 0) return "Pre-K";
  return ordinal(grade);
}

/**
 * The last grade a team at this level has: a middle school's 8th graders and a
 * high school's seniors move on. Youth teams have no fixed last grade.
 */
export function lastGrade(level: string): number | null {
  return level === "middle_school" ? 8 : level === "high_school" ? 12 : null;
}

const HS_YEAR: Record<string, number> = { FR: 9, FRESHMAN: 9, SO: 10, SOPH: 10, SOPHOMORE: 10, JR: 11, JUNIOR: 11, SR: 12, SENIOR: 12 };

/**
 * The class year from what a coach types or a spreadsheet holds: a grade ("7",
 * "7th", "Grade 8", "K", "Jr"), a class year ("2031", "Class of 2031", "'31"),
 * or nothing. A grade is read as of the current school year.
 */
export function classYearFrom(raw: string | number | null | undefined, today: Date): number | null {
  const t = String(raw ?? "").trim().toUpperCase().replace(/\.$/, "");
  if (!t) return null;
  const yearEnd = schoolYearEnd(today);
  const year = t.match(/^(?:CLASS OF\s*)?(20\d\d)$/) ?? t.match(/^(?:CLASS OF\s*)?'(\d\d)$/);
  if (year) return year[1]!.length === 2 ? 2000 + Number(year[1]) : Number(year[1]);
  if (t === "K" || t === "KG" || t === "KINDERGARTEN") return yearEnd + 12;
  if (HS_YEAR[t] !== undefined) return yearEnd + (12 - HS_YEAR[t]);
  const g = t.match(/^(?:GRADE\s*|GR\.?\s*)?(\d{1,2})(?:ST|ND|RD|TH)?(?:\s*GRADE)?$/);
  if (g) {
    const grade = Number(g[1]);
    if (grade >= 1 && grade <= 12) return yearEnd + (12 - grade);
  }
  return null;
}

// ---------- spreadsheet upload ----------

export interface RosterFile {
  players: NewPlayer[];
  /** columns in the file that were not read (email, phone, birthday...): never stored */
  ignored: string[];
  /** rows whose full last name was cut to an initial */
  trimmed: number;
  /** rows with no name, skipped */
  skipped: number;
  /** rows past LINES_MAX, left out */
  cut: number;
  error: string | null;
}

/** Split CSV text into rows of cells: quotes, commas inside quotes, CRLF, and semicolon or tab files. */
export function csvRows(text: string): string[][] {
  const body = text.replace(/^\uFEFF/, "");
  const first = body.split(/\r?\n/, 1)[0] ?? "";
  const count = (c: string) => first.split(c).length - 1;
  const sep = count("\t") > count(",") && count("\t") >= count(";") ? "\t" : count(";") > count(",") ? ";" : ",";
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < body.length; i++) {
    const c = body[i]!;
    if (quoted) {
      if (c === '"' && body[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"' && cell === "") quoted = true;
    else if (c === sep) {
      row.push(cell);
      cell = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && body[i + 1] === "\n") i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else cell += c;
  }
  if (cell !== "" || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((r) => r.some((x) => x.trim()));
}

type Column = "first" | "last" | "name" | "jersey" | "positions" | "grade" | "guardian";
const HEADINGS: Record<Column, string[]> = {
  first: ["first", "firstname", "fname", "givenname"],
  last: ["last", "lastname", "lname", "surname", "familyname"],
  name: ["name", "player", "playername", "fullname", "athlete", "athletename", "student", "studentname"],
  jersey: ["#", "no", "num", "number", "jersey", "jerseyno", "jerseynumber", "jerseynum"],
  positions: ["pos", "position", "positions"],
  grade: ["grade", "gr", "gradelevel", "class", "classof", "classyear", "gradyear", "graduationyear", "yog", "year", "yr"],
  // only a heading that says whose email it is: a plain "Email" column may be the player's own, and is never read
  guardian: [
    "parentemail", "parentsemail", "guardianemail", "parentguardianemail", "guardianparentemail", "parentorguardianemail",
    "motheremail", "fatheremail", "momemail", "dademail", "familyemail", "parent1email", "guardian1email", "emergencycontactemail",
  ],
};

function columnOf(heading: string): Column | null {
  const h = heading.trim().toLowerCase();
  const key = h === "#" ? "#" : h.replace(/[^a-z0-9]/g, "");
  for (const [col, names] of Object.entries(HEADINGS) as Array<[Column, string[]]>) if (names.includes(key)) return col;
  return null;
}

/** "Samuel Kowalski" / "Kowalski, Samuel" / ("Samuel", "Kowalski") -> "Samuel K"; whether a last name was cut. */
function shortName(name: string, first = "", last = ""): { name: string; cut: boolean } {
  let f = first.trim();
  let l = last.trim();
  if (!f && !l) {
    const n = name.replace(/\s+/g, " ").trim();
    if (n.includes(",")) {
      [l, f] = n.split(",", 2).map((x) => x.trim()) as [string, string];
    } else {
      const parts = n.split(" ");
      f = parts[0] ?? "";
      l = parts.length > 1 ? parts[parts.length - 1]! : "";
    }
  }
  f = f.split(/\s+/)[0] ?? "";
  const initial = l.replace(/[^\p{L}]/gu, "").slice(0, 1).toUpperCase();
  return { name: cleanName(initial ? `${f} ${initial}` : f), cut: l.replace(/\.$/, "").length > 1 };
}

/**
 * Read a roster spreadsheet saved as CSV. Headings decide the columns (Name, or
 * First and Last; Number; Position; Grade or Class). Only the first name and the
 * last initial are kept, and every other column is ignored and never stored.
 */
export function parseRosterCsv(text: string, today: Date): RosterFile {
  const rows = csvRows(text);
  const empty: RosterFile = { players: [], ignored: [], trimmed: 0, skipped: 0, cut: 0, error: null };
  if (!rows.length) return { ...empty, error: "The file is empty." };
  const header = rows[0]!;
  const cols = header.map(columnOf);
  const at = (c: Column) => cols.indexOf(c);
  if (at("name") < 0 && at("first") < 0) {
    return { ...empty, error: "No name column found. The first row should have headings such as Name (or First and Last), Number, Position and Grade." };
  }
  const ignored = header.filter((h, i) => !cols[i] && h.trim()).map((h) => h.trim());
  const cell = (r: string[], c: Column) => (at(c) >= 0 ? (r[at(c)] ?? "").trim() : "");
  let trimmed = 0;
  let skipped = 0;
  const players: NewPlayer[] = [];
  for (const r of rows.slice(1, LINES_MAX + 1)) {
    const short = shortName(cell(r, "name"), cell(r, "first"), cell(r, "last"));
    if (!short.name) {
      skipped++;
      continue;
    }
    if (short.cut) trimmed++;
    players.push({
      name: short.name,
      jersey: cleanJersey(cell(r, "jersey")),
      positions: cleanPositions(cell(r, "positions")),
      classYear: classYearFrom(cell(r, "grade"), today),
      guardianEmail: cleanGuardianEmail(cell(r, "guardian")),
    });
  }
  return { players, ignored, trimmed, skipped, cut: Math.max(0, rows.length - 1 - LINES_MAX), error: null };
}

/** The same player already on the roster: same name and the same number (or no number on either). */
export function alreadyOnRoster(p: NewPlayer, roster: Array<{ name: string; jersey: string | null }>): boolean {
  const key = (name: string, jersey: string | null) => `${name.toLowerCase().replace(/\s+/g, " ").trim()}|${cleanJersey(jersey) ?? ""}`;
  return roster.some((r) => key(r.name, r.jersey) === key(p.name, p.jersey));
}

// ---------- finding players on a big roster ----------

export type AccountStatus = "account" | "invited" | "not_invited";

export interface RosterFilter {
  /** a name or a jersey number */
  q?: string;
  /** a grade (1 to 12) or "none" */
  grade?: string;
  position?: string;
  status?: AccountStatus | "";
  /** another team of the program the player is also on, or "none" for this team only */
  also?: string;
  /** "yes": a parent email on the roster; "no": none yet */
  parent?: string;
}

/** The roster rows a coach's search and filters keep. Pure: the page and the link download use the same rules. */
export function filterRoster<R extends RosterRow & { personId?: string }>(
  rows: R[],
  f: RosterFilter,
  ctx: { today: Date; status: (r: R) => AccountStatus; teamsOf?: (r: R) => Set<string> | undefined },
): R[] {
  const q = (f.q ?? "").trim().toLowerCase().replace(/^#/, "");
  return rows.filter((r) => {
    if (q && !(r.name.toLowerCase().includes(q) || (r.jersey ?? "") === q)) return false;
    if (f.grade) {
      const g = gradeOf(r.classYear ?? null, ctx.today);
      if (f.grade === "none" ? g !== null : String(g) !== f.grade) return false;
    }
    if (f.position && !r.positions.some((p) => p.toUpperCase() === f.position!.toUpperCase())) return false;
    if (f.status && ctx.status(r) !== f.status) return false;
    if (f.parent === "yes" && !r.guardianEmail) return false;
    if (f.parent === "no" && r.guardianEmail) return false;
    if (f.also) {
      const on = ctx.teamsOf?.(r) ?? new Set<string>();
      if (f.also === "none" ? on.size > 0 : !on.has(f.also)) return false;
    }
    return true;
  });
}

/** One CSV cell, quoted when it needs to be; a leading = + - @ is defused so a spreadsheet never runs it. */
export function csvCell(v: string): string {
  const safe = /^[=+\-@]/.test(v) ? `'${v}` : v;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}
