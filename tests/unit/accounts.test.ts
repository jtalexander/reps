/** Account rules: usernames, passwords, placeholder emails, and where a reset goes. */
import { describe, expect, it } from "vitest";
import {
  isEmailLogin,
  isPlaceholderEmail,
  looksLikeEmail,
  maskEmail,
  normalizeUsername,
  passwordProblem,
  placeholderEmail,
  resetRecipient,
  temporaryPassword,
  usernameProblem,
} from "@/shared/accounts/rules";

describe("usernames", () => {
  it("accepts letters, numbers, dots, dashes and underscores", () => {
    for (const u of ["sam7", "Jayden.R", "marcus_22", "qb-1"]) expect(usernameProblem(u)).toBeNull();
  });
  it("rejects short, long, spaced and odd usernames with a reason", () => {
    for (const u of ["ab", "a".repeat(21), "sam k", "sam@k", ".sam", "_sam", ""]) expect(usernameProblem(u)).toBeTypeOf("string");
  });
  it("compares in lowercase", () => {
    expect(normalizeUsername("  SamK7 ")).toBe("samk7");
  });
});

describe("passwords", () => {
  it("needs ten characters", () => {
    expect(passwordProblem("123456789")).toBeTypeOf("string");
    expect(passwordProblem("1234567890")).toBeNull();
  });
  it("makes a temporary password a coach can read out", () => {
    let i = 0;
    const pw = temporaryPassword((max) => i++ % max);
    expect(pw).toMatch(/^[a-z2-9]{4}-[a-z2-9]{4}-[a-z2-9]{4}$/);
    expect(pw).not.toMatch(/[01ilo]/);
    expect(passwordProblem(pw)).toBeNull();
  });
});

describe("emails", () => {
  it("tells an email from a username in the sign-in box", () => {
    expect(isEmailLogin("coach@school.org")).toBe(true);
    expect(isEmailLogin("samk7")).toBe(false);
  });
  it("gives players an address nothing can be delivered to", () => {
    const e = placeholderEmail("SamK7");
    expect(e).toBe("samk7@players.repwon.invalid");
    expect(isPlaceholderEmail(e)).toBe(true);
    expect(isPlaceholderEmail("coach@school.org")).toBe(false);
  });
  it("checks a guardian email's shape", () => {
    expect(looksLikeEmail("mom@example.com")).toBe(true);
    for (const bad of ["mom", "mom@", "mom@example", "a b@example.com"]) expect(looksLikeEmail(bad)).toBe(false);
  });
  it("sends a player's reset to the guardian and never to the placeholder", () => {
    expect(resetRecipient({ email: placeholderEmail("samk7"), guardianEmail: "mom@example.com" })).toBe("mom@example.com");
    expect(resetRecipient({ email: placeholderEmail("samk7"), guardianEmail: null })).toBeNull();
    expect(resetRecipient({ email: "coach@school.org" })).toBe("coach@school.org");
  });
  it("masks an address", () => {
    expect(maskEmail("mom@example.com")).toBe("m•••@example.com");
  });
});
