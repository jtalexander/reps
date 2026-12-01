import { describe, expect, it } from "vitest";
import { coordinatorFor, recipientsFor, type RoutingCoach } from "@/domain/message-routing";

const staff: RoutingCoach[] = [
  { userId: "head", role: "owner", groups: [] },
  { userId: "qb", role: "coach", groups: ["QB"] },
  { userId: "rb", role: "coach", groups: ["RB"] },
  { userId: "oc", role: "coach", groups: ["OC"] },
  { userId: "db", role: "coach", groups: ["DB"] },
  { userId: "dc", role: "coach", groups: ["DC"] },
  { userId: "admin", role: "admin", groups: [] },
];
const to = (positionGroup: string, toRole: string | null, kind = "question") => [...recipientsFor({ kind, positionGroup, toRole }, staff)].sort();

describe("who a player's question is sent to", () => {
  it("goes to the coach the player picked and the head coach", () => {
    expect(to("DB", "position_coach")).toEqual(["db", "head"]);
    expect(to("DB", "coordinator")).toEqual(["dc", "head"]);
    expect(to("QB", "coordinator")).toEqual(["head", "oc"]);
  });

  it("never reaches a coach of another group: a DB's question doesn't go to the RB coach", () => {
    for (const r of ["position_coach", "coordinator", "head_coach"]) expect(to("DB", r)).not.toContain("rb");
  });

  it("to the head coach, the player's position coach is the second adult", () => {
    expect(to("DB", "head_coach")).toEqual(["db", "head"]);
  });

  it("always reaches at least two adults, taking the next in line", () => {
    // the head coach is also the only QB coach: the side's coordinator is added
    const small: RoutingCoach[] = [
      { userId: "head", role: "owner", groups: ["QB"] },
      { userId: "oc", role: "coach", groups: ["OC"] },
    ];
    expect([...recipientsFor({ kind: "question", positionGroup: "QB", toRole: "position_coach" }, small)].sort()).toEqual(["head", "oc"]);
    // nobody coaches the group or the side: an admin is added
    const bare: RoutingCoach[] = [
      { userId: "head", role: "owner", groups: [] },
      { userId: "admin", role: "admin", groups: [] },
      { userId: "other", role: "coach", groups: ["DL"] },
    ];
    expect([...recipientsFor({ kind: "question", positionGroup: "WR", toRole: "head_coach" }, bare)].sort()).toEqual(["admin", "head"]);
    // only one coach on the whole staff: just that one (nobody else exists)
    expect([...recipientsFor({ kind: "question", positionGroup: "WR", toRole: "position_coach" }, [{ userId: "head", role: "owner", groups: [] }])]).toEqual(["head"]);
  });

  it("a position group's thread goes to that group's coaches and the head coach", () => {
    expect(to("QB", null, "position")).toEqual(["head", "qb"]);
  });

  it("a question to a coordinator falls back to the head coach when nobody coordinates that side", () => {
    expect(coordinatorFor("LB", { role: "owner" }, [], new Set(["OC"]))).toBe(true);
    const noDc = staff.filter((c) => c.userId !== "dc");
    // no defensive coordinator and no LB coach: the head coach, and an admin as the second adult; never the offensive coordinator
    expect([...recipientsFor({ kind: "question", positionGroup: "LB", toRole: "coordinator" }, noDc)].sort()).toEqual(["admin", "head"]);
  });
});
