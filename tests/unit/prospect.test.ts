/** Prospect's pure rules: what the public may see, trainer grants, measurables, links, theme, roles. */
import { describe, expect, it } from "vitest";
import { can, STANDARD } from "@/shared/access/permissions";
import { cleanScopes, grantAllows, grantState, type Grant } from "@/prospect/grants";
import { cleanSlug, highlightUrl, webUrl } from "@/prospect/links";
import { formatHeight, formatValue, metricKey, presetFor, progress, sourceLabel, type Point } from "@/prospect/metrics";
import { consentValid, currentConsent, grade, isPublic, MIN_GRADED, publicProfile, publishBlocker, visibleGroups, type ProfileSource } from "@/prospect/publish";
import { contrast, inkOn, themeVars } from "@/prospect/theme";

const granted = { grantedAt: new Date("2026-11-01"), revokedAt: null };
const point = (on: string, value: number, extra: Partial<Point> = {}): Point => ({ on, value, source: "staff", verified: false, ...extra });

function source(over: Partial<ProfileSource> = {}): ProfileSource {
  return {
    publicOn: true,
    school: "Demo High",
    player: { name: "Sam K", jersey: "7", positions: ["QB"], active: true },
    profile: {
      displayName: "Sam Keller",
      gradYear: 2028,
      heightIn: 74,
      weightLb: 190,
      bio: "Two-year starter.",
      published: true,
      showMeasurables: true,
      showGrades: true,
      showHighlights: true,
      publishedMetricIds: ["m-forty"],
    },
    consent: granted,
    series: [
      { metricId: "m-forty", label: "40-yard dash", unit: "sec", category: "speed", better: "lower", points: [point("2026-06-01", 4.9), point("2026-10-01", 4.72, { source: "trainer", verified: true, verifiedBy: "Dana Ruiz", verifiedOrg: "Peak Speed" })] },
      { metricId: "m-bench", label: "Bench press", unit: "lb", category: "strength", better: "higher", points: [point("2026-06-01", 185)] },
    ],
    grades: { playbook: { credit: 42.5, total: 50 }, concepts: { credit: 3, total: 4 } },
    highlights: [{ title: "Junior season", url: "https://www.hudl.com/video/3/1/abc" }],
    ...over,
  };
}

describe("what the public may see", () => {
  it("nothing is public by default", () => {
    const fresh = { displayName: "", gradYear: null, heightIn: null, weightLb: null, bio: "", published: false, showMeasurables: false, showGrades: false, showHighlights: false, publishedMetricIds: [] };
    expect(publicProfile(source({ profile: fresh }))).toBeNull();
    expect(publicProfile(source({ profile: null }))).toBeNull();
  });

  it("needs all four: page on, player on the roster, consent on record, profile published", () => {
    const s = source();
    expect(publicProfile(s)).not.toBeNull();
    expect(publicProfile({ ...s, publicOn: false })).toBeNull();
    expect(publicProfile({ ...s, player: { ...s.player, active: false } })).toBeNull();
    expect(publicProfile({ ...s, consent: null })).toBeNull();
    expect(publicProfile({ ...s, consent: { grantedAt: null, revokedAt: null } })).toBeNull();
    expect(publicProfile({ ...s, consent: { grantedAt: new Date(), revokedAt: new Date() } })).toBeNull();
    expect(publicProfile({ ...s, profile: { ...s.profile!, published: false } })).toBeNull();
  });

  it("each group shows only when its own switch is on", () => {
    const s = source();
    const all = publicProfile(s)!;
    expect(all.measurables).toHaveLength(1);
    expect(all.grades).toBeDefined();
    expect(all.highlights).toHaveLength(1);
    for (const [field, key] of [
      ["showMeasurables", "measurables"],
      ["showGrades", "grades"],
      ["showHighlights", "highlights"],
    ] as const) {
      const out = publicProfile({ ...s, profile: { ...s.profile!, [field]: false } })!;
      expect(out[key]).toBeUndefined();
      expect(JSON.stringify(out)).not.toContain(key === "measurables" ? "40-yard" : key === "grades" ? "answered" : "hudl.com");
    }
    const none = publicProfile({ ...s, profile: { ...s.profile!, showMeasurables: false, showGrades: false, showHighlights: false } })!;
    expect(Object.keys(none).sort()).toEqual(["bio", "gradYear", "height", "jersey", "name", "positions", "school", "weightLb"]);
  });

  it("group switches show nothing while the profile is not public", () => {
    const state = { published: false, showMeasurables: true, showGrades: true, showHighlights: true };
    expect(visibleGroups({ state, consent: granted, publicOn: true, playerActive: true })).toEqual({ measurables: false, grades: false, highlights: false });
    expect(visibleGroups({ state: { ...state, published: true }, consent: null, publicOn: true, playerActive: true })).toEqual({ measurables: false, grades: false, highlights: false });
    expect(isPublic({ state: { published: true }, consent: granted, publicOn: true, playerActive: true })).toBe(true);
  });

  it("shows only the measurables a coach picked, and marks who reported the latest number", () => {
    const out = publicProfile(source())!;
    expect(out.measurables!.map((m) => m.label)).toEqual(["40-yard dash"]);
    expect(out.measurables![0]!.latestSource).toBe("Verified by Dana Ruiz, Peak Speed");
    expect(out.measurables![0]!.progress.improvement).toBeCloseTo(0.18);
  });

  it("never carries contact details, a birth date, an address, a username or the guardian", () => {
    const loaded = source() as ProfileSource & Record<string, unknown>;
    // things that exist elsewhere in the app, pushed in as if a query had over-selected
    Object.assign(loaded.player, { userId: "u1", email: "sam@example.com", guardianEmail: "mom@example.com", username: "samk7", phone: "555-0100", dateOfBirth: "2010-01-01", address: "1 Main St" });
    Object.assign(loaded.consent!, { guardianName: "Pat Keller", token: "secret-token" });
    Object.assign(loaded.profile!, { token: "profile-token" });
    const text = JSON.stringify(publicProfile(loaded));
    for (const leak of ["example.com", "samk7", "555-0100", "2010-01-01", "Main St", "Pat Keller", "secret-token", "profile-token", "u1"]) expect(text).not.toContain(leak);
  });

  it("uses the roster name when no display name is set", () => {
    const s = source();
    expect(publicProfile({ ...s, profile: { ...s.profile!, displayName: "  " } })!.name).toBe("Sam K");
  });

  it("a grade needs enough answers behind it", () => {
    expect(grade({ credit: 9, total: MIN_GRADED - 1 })).toBeNull();
    expect(grade({ credit: 8.5, total: 10 })).toEqual({ percent: 85, answered: 10 });
    expect(grade(null)).toBeNull();
    const out = publicProfile(source())!;
    expect(out.grades).toEqual({ playbook: { percent: 85, answered: 50 }, concepts: null });
  });

  it("consent counts only when given and not withdrawn; a coach is told why publishing is blocked", () => {
    expect(consentValid(null)).toBe(false);
    expect(consentValid({ grantedAt: null, revokedAt: null })).toBe(false);
    expect(consentValid(granted)).toBe(true);
    expect(currentConsent([{ grantedAt: null, revokedAt: null }, { grantedAt: new Date(), revokedAt: new Date() }])).toBeNull();
    expect(currentConsent([{ grantedAt: null, revokedAt: null }, granted])).toBe(granted);
    expect(publishBlocker({ consent: null, publicOn: true, playerActive: true })).toMatch(/parent or guardian/);
    expect(publishBlocker({ consent: granted, publicOn: true, playerActive: false })).toMatch(/roster/);
    expect(publishBlocker({ consent: granted, publicOn: false, playerActive: true })).toBeNull();
  });
});

describe("trainer grants", () => {
  const live: Grant = { userId: "t1", scopes: ["speed"], canLog: true, canVerify: false, expiresOn: "2026-12-31", acceptedAt: new Date(), revokedAt: null };
  it("is live only once accepted, until it expires or is revoked", () => {
    expect(grantState({ ...live, userId: null, acceptedAt: null }, "2026-11-28")).toBe("invited");
    expect(grantState(live, "2026-11-28")).toBe("live");
    expect(grantState(live, "2026-12-31")).toBe("live");
    expect(grantState(live, "2027-01-01")).toBe("expired");
    expect(grantState({ ...live, revokedAt: new Date() }, "2026-11-28")).toBe("revoked");
  });
  it("covers only the trainer it was given to, the data named, and the rights given", () => {
    expect(grantAllows(live, "t1", "view", "speed", "2026-11-28")).toBe(true);
    expect(grantAllows(live, "t1", "log", "speed", "2026-11-28")).toBe(true);
    expect(grantAllows(live, "t1", "verify", "speed", "2026-11-28")).toBe(false);
    expect(grantAllows(live, "t1", "view", "strength", "2026-11-28")).toBe(false);
    expect(grantAllows(live, "someone-else", "view", "speed", "2026-11-28")).toBe(false);
    expect(grantAllows({ ...live, canLog: false }, "t1", "log", "speed", "2026-11-28")).toBe(false);
    expect(grantAllows({ ...live, canVerify: true }, "t1", "verify", "speed", "2026-11-28")).toBe(true);
    for (const action of ["view", "log", "verify"] as const) {
      expect(grantAllows({ ...live, canVerify: true }, "t1", action, "speed", "2027-01-01")).toBe(false);
      expect(grantAllows({ ...live, canVerify: true, revokedAt: new Date() }, "t1", action, "speed", "2026-11-28")).toBe(false);
      expect(grantAllows({ ...live, canVerify: true, acceptedAt: null }, "t1", action, "speed", "2026-11-28")).toBe(false);
    }
  });
  it("keeps only strength and speed as scopes", () => {
    expect(cleanScopes(["speed", "grades", "strength", "contact"])).toEqual(["strength", "speed"]);
  });
});

describe("measurables", () => {
  it("come from a preset per sport, not from the code that uses them", () => {
    expect(presetFor("football").map((m) => m.key)).toContain("forty");
    expect(presetFor("lacrosse")).toEqual([]);
    expect(metricKey("  Hang Clean (1RM) ")).toBe("hang_clean_1rm");
  });
  it("improvement is positive when the player got better, whichever way better runs", () => {
    const faster = progress([point("2026-09-01", 4.7), point("2026-03-01", 4.95), point("2026-06-01", 4.8)], "lower")!;
    expect(faster.first.value).toBe(4.95);
    expect(faster.latest.value).toBe(4.7);
    expect(faster.improvement).toBeCloseTo(0.25);
    expect(faster.best.value).toBe(4.7);
    const stronger = progress([point("2026-03-01", 185), point("2026-09-01", 225), point("2026-06-01", 235)], "higher")!;
    expect(stronger.improvement).toBe(40);
    expect(stronger.best.value).toBe(235);
    expect(progress([], "higher")).toBeNull();
  });
  it("keeps verified numbers apart from reported ones", () => {
    const p = progress([point("2026-03-01", 4.6, { source: "player" }), point("2026-06-01", 4.8, { verified: true, verifiedBy: "Dana Ruiz" })], "lower")!;
    expect(p.best.value).toBe(4.6);
    expect(p.bestVerified!.value).toBe(4.8);
    expect(sourceLabel(p.best)).toBe("Self-reported");
    expect(sourceLabel(p.bestVerified!)).toBe("Verified by Dana Ruiz");
    expect(sourceLabel(point("2026-01-01", 1))).toBe("Reported by staff");
  });
  it("formats numbers for reading", () => {
    expect(formatValue(4.7, "sec")).toBe("4.70 sec");
    expect(formatValue(225, "lb")).toBe("225 lb");
    expect(formatHeight(74)).toBe("6'2\"");
    expect(formatHeight(null)).toBe("");
  });
});

describe("links and theme", () => {
  it("takes Hudl links only for highlights", () => {
    expect(highlightUrl("hudl.com/video/3/1/abc")).toBe("https://hudl.com/video/3/1/abc");
    expect(highlightUrl("http://www.hudl.com/v/2Abc")).toBe("https://www.hudl.com/v/2Abc");
    for (const bad of ["https://evil.com/hudl.com", "https://hudl.com.evil.com/x", "javascript:alert(1)", "https://user:pw@hudl.com/x", "", "notaurl"]) expect(highlightUrl(bad)).toBeNull();
  });
  it("takes any web address for a camp, never a script", () => {
    expect(webUrl("camps.example.edu/register")).toBe("https://camps.example.edu/register");
    expect(webUrl("javascript:alert(1)")).toBeNull();
    expect(webUrl("localhost")).toBeNull();
  });
  it("makes a tidy page address", () => {
    expect(cleanSlug("  Rock Canyon H.S. Football! ")).toBe("rock-canyon-h-s-football");
  });
  it("always picks text that can be read on the school's colors", () => {
    for (const color of ["#000000", "#ffffff", "#ffd700", "#1d3557", "#c8102e", "#7fd4ff"]) {
      expect(contrast(color, inkOn(color))).toBeGreaterThanOrEqual(4.5);
      const vars = themeVars(color, "#ffd700");
      expect(contrast(vars["--school"]!, vars["--school-ink"]!)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(vars["--brand"]!, vars["--bg"]!)).toBeGreaterThanOrEqual(3);
    }
    expect(themeVars("not-a-color", "#zzzzzz")["--school"]).toBe("#1d3557");
  });
});

describe("staff roles", () => {
  it("assistants manage plans and profiles; publishing needs a coordinator or above", () => {
    expect(STANDARD.coach).toContain("prospect.edit");
    expect(can("coach", "prospect.publish")).toBe(false);
    expect(can("coordinator", "prospect.publish")).toBe(true);
    expect(can("owner", "prospect.publish")).toBe(true);
    expect(can("viewer", "prospect.edit")).toBe(false);
    expect(can("coach", "prospect.publish", { coach: { "prospect.publish": true } })).toBe(true);
  });
});
