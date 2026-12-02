/** The roster, shared by every RepWon product: its rules, and who may write it. */
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { alreadyOnRoster, cleanGuardianEmail, classYearFrom, csvCell, filterRoster, LINES_MAX, linesPastLimit, cleanJersey, cleanPositions, csvRows, gradeLabel, gradeOf, lastGrade, parseRosterCsv, parseRosterLines, rosterProblems, schoolYearEnd } from "@/shared/roster/rules";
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
      { name: "Samuel K", jersey: "12", positions: ["WR", "DB"], classYear: 2031, guardianEmail: null },
      { name: "Jay R", jersey: "7", positions: ["QB"], classYear: 2031, guardianEmail: null },
      { name: "Bo L", jersey: null, positions: ["RB"], classYear: 2028, guardianEmail: null },
    ]);
    expect(r.ignored).toEqual(["Email", "Phone", "DOB"]);
    expect(r.trimmed).toBe(3);
    expect(JSON.stringify(r.players)).not.toMatch(/Kowalski|sam@x|555|2013/);
  });

  it("reads the parent email only from a column that says it's the parent's", () => {
    const csv = "Name,Email,Parent/Guardian Email\nSam Kowalski,sam.k@student.org,\"Mom@Example.com; dad@example.com\"\nJo Park,jo@student.org,\nBo Lee,bo@student.org,not-an-email";
    const r = parseRosterCsv(csv, fall);
    expect(r.players.map((p) => p.guardianEmail)).toEqual(["mom@example.com", null, null]);
    expect(r.ignored).toEqual(["Email"]);
    expect(JSON.stringify(r.players)).not.toMatch(/student\.org/);
    expect(parseRosterCsv("Name,Email\nSam K,sam@x.org", fall).players[0]!.guardianEmail).toBeNull();
    expect(cleanGuardianEmail(" A@B.co ")).toBe("a@b.co");
  });

  it("lists players with no parent email once the roster holds any", () => {
    const rows = [
      { id: "1", name: "Sam K", jersey: "1", positions: [], guardianEmail: "a@b.co" },
      { id: "2", name: "Jo P", jersey: "2", positions: [], guardianEmail: null },
    ];
    expect(rosterProblems(rows)).toEqual([{ kind: "no_guardian", players: [{ id: "2", name: "Jo P" }] }]);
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

describe("big rosters", () => {
  const fall = new Date("2026-10-15T12:00:00Z");
  const rows = [
    { id: "1", personId: "a", name: "Sam K", jersey: "12", positions: ["Z"], classYear: 2030 },
    { id: "2", personId: "b", name: "Samir T", jersey: "4", positions: ["QB"], classYear: 2029 },
    { id: "3", personId: "c", name: "Bo L", jersey: null, positions: ["RB", "LB"], classYear: null },
  ];
  const status = (r: { id: string }) => (r.id === "1" ? "account" : r.id === "2" ? "invited" : "not_invited") as "account" | "invited" | "not_invited";
  const teamsOf = (r: { personId: string }) => (r.personId === "a" ? new Set(["jv"]) : undefined);
  const ids = (f: Parameters<typeof filterRoster>[1]) => filterRoster(rows, f, { today: fall, status, teamsOf }).map((r) => r.id);

  it("finds by name or number, and filters by grade, position, account and other team", () => {
    expect(ids({})).toEqual(["1", "2", "3"]);
    expect(ids({ q: "sam" })).toEqual(["1", "2"]);
    expect(ids({ q: "#4" })).toEqual(["2"]);
    expect(ids({ grade: "9" })).toEqual(["1"]);
    expect(ids({ grade: "none" })).toEqual(["3"]);
    expect(ids({ position: "lb" })).toEqual(["3"]);
    expect(ids({ status: "invited" })).toEqual(["2"]);
    expect(ids({ also: "jv" })).toEqual(["1"]);
    expect(ids({ also: "none" })).toEqual(["2", "3"]);
    expect(ids({ q: "sam", status: "account", also: "jv" })).toEqual(["1"]);
  });

  it("reads up to 500 players and says how many were left out", () => {
    expect(LINES_MAX).toBe(500);
    const lines = Array.from({ length: 503 }, (_, i) => `Kid ${i} ${i % 100}, QB`).join("\n");
    expect(parseRosterLines(lines)).toHaveLength(500);
    expect(linesPastLimit(lines)).toBe(3);
    expect(linesPastLimit("Sam K 7, QB\n\n")).toBe(0);
    const csv = ["Name,Number", ...Array.from({ length: 501 }, (_, i) => `Kid ${i},${i % 100}`)].join("\n");
    expect(parseRosterCsv(csv, fall)).toMatchObject({ cut: 1 });
    expect(parseRosterCsv(csv, fall).players).toHaveLength(500);
  });

  it("CSV cells: quoted when needed, and never a formula", () => {
    expect(csvCell("Sam K")).toBe("Sam K");
    expect(csvCell('Bo "Tank" L, Jr')).toBe('"Bo ""Tank"" L, Jr"');
    expect(csvCell("=HYPERLINK(1)")).toBe("'=HYPERLINK(1)");
    expect(csvCell("-1")).toBe("'-1");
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
