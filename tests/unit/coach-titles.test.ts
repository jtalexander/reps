import { describe, expect, it } from "vitest";
import { OTHER_TITLE, titleFromForm } from "@/app/t/[teamId]/settings/coach-titles";

const form = (fields: Record<string, string>) => {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.set(k, v);
  return fd;
};

describe("coach title form", () => {
  it("takes the picked title", () => {
    expect(titleFromForm(form({ pick: "RB Coach" }))).toBe("RB Coach");
  });
  it("clears the title with No title", () => {
    expect(titleFromForm(form({ pick: "" }))).toBe("");
  });
  it("takes the typed title under Other, trimmed and capped at 40", () => {
    expect(titleFromForm(form({ pick: OTHER_TITLE, custom: "  Kicking Coach " }))).toBe("Kicking Coach");
    expect(titleFromForm(form({ pick: OTHER_TITLE, custom: "x".repeat(60) }))).toHaveLength(40);
  });
  it("ignores a typed title unless Other is picked", () => {
    expect(titleFromForm(form({ pick: "QB Coach", custom: "Something else" }))).toBe("QB Coach");
  });
  it("still reads the old single title field", () => {
    expect(titleFromForm(form({ title: "OL Coach" }))).toBe("OL Coach");
  });
});
