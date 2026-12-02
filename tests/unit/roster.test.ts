/** The roster, shared by every RepWon product: its rules, and who may write it. */
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { cleanJersey, cleanPositions, parseRosterLines, rosterProblems } from "@/shared/roster/rules";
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
