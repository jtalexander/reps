/** The roster, shared by every RepWon product: its rules, and who may write it. */
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { alreadyOnRoster, classYearFrom, cleanJersey, cleanPositions, csvRows, gradeLabel, gradeOf, lastGrade, parseRosterCsv, parseRosterLines, rosterProblems, schoolYearEnd } from "@/shared/roster/rules";
import { can, ROLES } from "@/shared/access/permissions";

describe("roster rules", () => {
  it("reads one player per line: name, number, then positions after a comma", () => {
    expect(parseRosterLines("Sam K 7, QB\n\n  Jayden R #12, x/z  \nMarcus T, RB, FB\nTy B 00\nAl  Q")).toEqual([
      { name: "Sam K", jersey: "7", positions: ["QB"] },
      { name: "Jayden R", jersey: "12", positions: ["X", "Z"] },
      { name: "Marcus T", jersey: null, positions: ["RB", "FB"] },
      { name: "Ty B", jersey: "00", positions: [] },
      { name: "Al Q", jersey: null, positions: [] },
    ]);
  });

  it("keeps 0 and 00 apart and drops anything that isn't a number", () => {
    expect(["0", "00", "#7", " 12 ", "123", "7a", "", null].map(cleanJersey)).toEqual(["0", "00", "7", "12", null, null, null, null]);
  });

  it("positions are upper case, without repeats, at most four", () => {
    expect(cleanPositions("x z, X / h y f")).toEqual(["X", "Z", "H", "Y"]);
  });

  it("lists what to fix: shared numbers, missing numbers, positions nothing uses", () => {
    const rows = [
      { id: "1", name: "Sam K", jersey: "12", positions: ["Z"] },
      { id: "2", name: "Jo P", jersey: "#12", positions: ["H"] },
      { id: "3", name: "Ty B", jersey: null, positions: ["TB"] },
      { id: "4", name: "Al Q", jersey: "12", positions: ["X"], active: false },
      { id: "5", name: "Ed W", jersey: "0", positions: ["qb"] },
      { id: "6", name: "Bo V", jersey: "00", positions: ["QB"] },
    ];
    expect(rosterProblems(rows, ["QB", "X", "Z", "H"])).toEqual([
      { kind: "shared_number", number: "12", players: [{ id: "1", name: "Sam K" }, { id: "2", name: "Jo P" }] },
      { kind: "no_number", players: [{ id: "3", name: "Ty B" }] },
      { kind: "unknown_position", player: { id: "3", name: "Ty B" }, positions: ["TB"] },
    ]);
    // nothing drawn yet: positions aren't checked
    expect(rosterProblems(rows).some((p) => p.kind === "unknown_position")).toBe(false);
  });

  it("the head coach, admins and coordinators manage the roster; assistants and view-only don't", () => {
    expect(ROLES.filter((r) => can(r, "roster.manage"))).toEqual(["owner", "admin", "coordinator"]);
  });
});

describe("grades from the class year", () => {
  const fall = new Date("2026-10-15T12:00:00Z");
  const spring = new Date("2027-03-01T12:00:00Z");
  const summer = new Date("2027-07-02T12:00:00Z");

  it("the school year turns over on July 1", () => {
    expect([fall, spring, summer].map(schoolYearEnd)).toEqual([2027, 2027, 2028]);
  });

  it("a grade moves up by itself and a senior graduates", () => {
    expect([fall, spring, summer].map((d) => gradeLabel(gradeOf(2032, d)))).toEqual(["7th", "7th", "8th"]);
    expect([fall, summer].map((d) => gradeLabel(gradeOf(2027, d)))).toEqual(["12th", "Graduated"]);
    expect(gradeLabel(gradeOf(null, fall))).toBe("");
    expect([1, 2, 3, 11, 0].map(gradeLabel)).toEqual(["1st", "2nd", "3rd", "11th", "K"]);
  });

  it("a middle school's last grade is 8th, a high school's 12th, a youth team has none", () => {
    expect(["middle_school", "high_school", "youth"].map(lastGrade)).toEqual([8, 12, null]);
  });

  it("reads a grade or a class year however it's written", () => {
    const read = (v: string) => classYearFrom(v, fall);
    expect(["7", "7th", "Grade 7", "gr. 7", "7th grade"].map(read)).toEqual([2032, 2032, 2032, 2032, 2032]);
    expect(["Fr", "So", "Jr.", "Sr", "Senior"].map(read)).toEqual([2030, 2029, 2028, 2027, 2027]);
    expect(["2031", "Class of 2031", "'31"].map(read)).toEqual([2031, 2031, 2031]);
    expect(["", "13", "abc", "0"].map(read)).toEqual([null, null, null, null]);
    expect(read("K")).toBe(2039);
  });
});

describe("roster spreadsheet", () => {
  const fall = new Date("2026-10-15T12:00:00Z");

  it("splits CSV cells: quotes, commas in quotes, CRLF, semicolons, tabs", () => {
    expect(csvRows('a,"b, c","say ""hi"""\r\n1,2,3\r\n\r\n')).toEqual([["a", "b, c", 'say "hi"'], ["1", "2", "3"]]);
    expect(csvRows("a;b\n1;2")).toEqual([["a", "b"], ["1", "2"]]);
    expect(csvRows("a\tb\n1\t2")).toEqual([["a", "b"], ["1", "2"]]);
  });

  it("keeps the first name and last initial, reads number, positions and grade, ignores everything else", () => {
    const csv = ["Last Name,First Name,Jersey #,Pos,Grade,Email,Phone,DOB", "Kowalski,Samuel,12,WR/DB,8,sam@x.org,555,2013-01-01", "Ruiz,Jay,7,QB,8th,,,", ",,,,,,,", "Lee,Bo,,RB,Jr,,,"].join("\n");
    const r = parseRosterCsv(csv, fall);
    expect(r.error).toBeNull();
    expect(r.players).toEqual([
      { name: "Samuel K", jersey: "12", positions: ["WR", "DB"], classYear: 2031 },
      { name: "Jay R", jersey: "7", positions: ["QB"], classYear: 2031 },
      { name: "Bo L", jersey: null, positions: ["RB"], classYear: 2028 },
    ]);
    expect(r.ignored).toEqual(["Email", "Phone", "DOB"]);
    expect(r.trimmed).toBe(3);
    expect(JSON.stringify(r.players)).not.toMatch(/Kowalski|sam@x|555|2013/);
  });

  it("one name column: 'First Last', 'Last, First' and already-short names", () => {
    const r = parseRosterCsv('Player,No.,Class of\nSamuel Kowalski,12,2031\n"Ruiz, Jay",7,2030\nSam K,3,\nCher,9,', fall);
    expect(r.players.map((p) => [p.name, p.classYear])).toEqual([["Samuel K", 2031], ["Jay R", 2030], ["Sam K", null], ["Cher", null]]);
    expect(r.trimmed).toBe(2);
  });

  it("says what's wrong when there's no name column", () => {
    expect(parseRosterCsv("Number,Position\n12,QB", fall).error).toMatch(/No name column/);
    expect(parseRosterCsv("", fall).error).toMatch(/empty/);
  });

  it("knows a player who is already on the roster", () => {
    const roster = [{ name: "Sam K", jersey: "12" }, { name: "Jo P", jersey: null }];
    expect(alreadyOnRoster({ name: "sam  k", jersey: "#12", positions: [] }, roster)).toBe(true);
    expect(alreadyOnRoster({ name: "Sam K", jersey: "7", positions: [] }, roster)).toBe(false);
    expect(alreadyOnRoster({ name: "Jo P", jersey: null, positions: [] }, roster)).toBe(true);
  });
});

describe("only the shared roster writes roster rows", () => {
  const root = path.resolve(import.meta.dirname, "../../src");
  const allowed = [path.join(root, "shared/roster/"), path.join(root, "shared/accounts/")];
  const files = (dir: string): string[] =>
    readdirSync(dir).flatMap((f) => {
      const full = path.join(dir, f);
      return statSync(full).isDirectory() ? files(full) : /\.tsx?$/.test(f) ? [full] : [];
    });

  it("no insert, update or delete on players anywhere else", () => {
    const writers = files(root).filter((f) => !allowed.some((a) => f.startsWith(a)) && /\.(insert|update|delete)\(\s*players\s*\)/.test(readFileSync(f, "utf8")));
    expect(writers.map((f) => path.relative(root, f))).toEqual([]);
  });
});
