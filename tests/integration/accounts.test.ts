/**
 * Accounts: a player claims a roster spot with a username, a password and a
 * parent's email; the spot is theirs alone; coaches can take the account off
 * or set a new password; deleting a player deletes the account.
 */
import { and, eq } from "drizzle-orm";
import type { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { createDb, type Db } from "@/db";
import { authAccounts, players, sessions, teamCoaches, teams, users } from "@/db/schema";

let db: Db;
let pool: Pool;
let coachId: string;
let teamA: string;
let teamB: string;
const stamp = Date.now().toString(36);
const name = (n: string) => `${n}${stamp}`.slice(0, 20);

async function addPlayer(teamId: string, playerName: string) {
  const [p] = await db.insert(players).values({ teamId, name: playerName, positions: ["QB"] }).returning();
  return p!.id;
}

beforeAll(async () => {
  process.env.DATABASE_URL = inject("dbUrl");
  process.env.BETTER_AUTH_SECRET ??= "test-secret-test-secret-test-secret";
  ({ db, pool } = createDb(inject("dbUrl")));
  const [u] = await db.insert(users).values({ name: "Coach", email: `acct${stamp}@x.test` }).returning();
  coachId = u!.id;
  const { createTeam } = await import("@/server/teams");
  teamA = (await createTeam(db, coachId, "Accounts A", "high_school")).id;
  teamB = (await createTeam(db, coachId, "Accounts B", "high_school")).id;
});
afterAll(async () => {
  await pool?.end();
});

describe("player accounts", () => {
  it("makes an account for a roster spot and keeps only the guardian's email", async () => {
    const { createPlayerAccount, spotsForUser } = await import("@/shared/accounts/server");
    const playerId = await addPlayer(teamA, "Sam K");
    const { userId } = await createPlayerAccount({ teamId: teamA, playerId, username: name("SamK"), password: "correct-horse-1", guardianEmail: " Mom@Example.com " });
    const [user] = await db.select().from(users).where(eq(users.id, userId));
    expect(user).toMatchObject({ kind: "player", name: "Sam K", username: name("SamK").toLowerCase(), guardianEmail: "mom@example.com" });
    expect(user!.email.endsWith("@players.repwon.invalid")).toBe(true);
    const spots = await spotsForUser(userId, db);
    expect(spots.map((s) => s.player.id)).toEqual([playerId]);
    expect(spots[0]!.team.id).toBe(teamA);
  });

  it("the parent email is the coach's: a kid can't set or change it, and consent only trusts the roster's", async () => {
    const { createPlayerAccount } = await import("@/shared/accounts/server");
    const r = await import("@/shared/roster/server");
    const [onFile] = await db.insert(players).values({ teamId: teamA, name: "Tia W", guardianEmail: "real.parent@example.com" }).returning();
    // the kid types a made-up address: the roster's wins
    const { userId } = await createPlayerAccount({ teamId: teamA, playerId: onFile!.id, username: name("tiaw"), password: "correct-horse-5", guardianEmail: "me.pretending@example.com" });
    const [kid] = await db.select().from(users).where(eq(users.id, userId));
    expect(kid!.guardianEmail).toBe("real.parent@example.com");

    // the coach changes it: roster and account both; a bad address changes nothing
    expect(await r.updatePlayer(teamA, onFile!.id, { name: "Tia W", jersey: "", positions: "", guardianEmail: "Mom.New@Example.com" }, new Date(), db)).toBe("ok");
    expect((await r.rosterPlayer(teamA, onFile!.id, {}, db))!.guardianEmail).toBe("mom.new@example.com");
    expect((await db.select().from(users).where(eq(users.id, userId)))[0]!.guardianEmail).toBe("mom.new@example.com");
    expect(await r.updatePlayer(teamA, onFile!.id, { name: "Tia W", jersey: "", positions: "", guardianEmail: "not an email" }, new Date(), db)).toBe("bad_email");
    expect((await r.rosterPlayer(teamA, onFile!.id, {}, db))!.guardianEmail).toBe("mom.new@example.com");
    expect(await r.updatePlayer(teamB, onFile!.id, { name: "X", jersey: "", positions: "", guardianEmail: "hijack@example.com" }, new Date(), db)).toBe("ok");
    expect((await r.rosterPlayer(teamA, onFile!.id, {}, db))!.guardianEmail).toBe("mom.new@example.com"); // another team: nothing

    // no parent email on the roster: the kid's typed one stays on the account only, until the coach confirms it
    const [none] = await db.insert(players).values({ teamId: teamA, name: "Ray B" }).returning();
    await createPlayerAccount({ teamId: teamA, playerId: none!.id, username: name("rayb"), password: "correct-horse-6", guardianEmail: "typed@example.com" });
    expect((await r.rosterPlayer(teamA, none!.id, {}, db))!.guardianEmail).toBeNull();
    expect(await r.confirmTypedGuardian(teamB, none!.id, db)).toBe(false);
    expect(await r.confirmTypedGuardian(teamA, none!.id, db)).toBe(true);
    expect((await r.rosterPlayer(teamA, none!.id, {}, db))!.guardianEmail).toBe("typed@example.com");
    expect(await r.confirmTypedGuardian(teamA, none!.id, db)).toBe(false); // already on the roster
  });

  it("signs the player in by username, and not with a wrong password", async () => {
    const { createPlayerAccount } = await import("@/shared/accounts/server");
    const { auth } = await import("@/lib/auth");
    const playerId = await addPlayer(teamA, "Jayden R");
    await createPlayerAccount({ teamId: teamA, playerId, username: name("jayden"), password: "correct-horse-2", guardianEmail: "dad@example.com" });
    const ok = await auth.api.signInUsername({ body: { username: name("JAYDEN"), password: "correct-horse-2" } });
    expect(ok?.user.name).toBe("Jayden R");
    await expect(auth.api.signInUsername({ body: { username: name("jayden"), password: "wrong-password-0" } })).rejects.toThrow();
  });

  it("refuses a second account for the same name, a taken username, and bad input", async () => {
    const { createPlayerAccount, AccountError } = await import("@/shared/accounts/server");
    const playerId = await addPlayer(teamA, "Marcus T");
    const other = await addPlayer(teamA, "Devon P");
    const base = { teamId: teamA, playerId, password: "correct-horse-3", guardianEmail: "g@example.com" };
    await createPlayerAccount({ ...base, username: name("marcus") });
    const before = (await db.select({ id: users.id }).from(users)).length;
    await expect(createPlayerAccount({ ...base, username: name("imposter") })).rejects.toBeInstanceOf(AccountError);
    await expect(createPlayerAccount({ ...base, playerId: other, username: name("MARCUS") })).rejects.toThrow(/taken/);
    await expect(createPlayerAccount({ ...base, playerId: other, username: "a b" })).rejects.toBeInstanceOf(AccountError);
    await expect(createPlayerAccount({ ...base, playerId: other, username: name("devon"), password: "short" })).rejects.toBeInstanceOf(AccountError);
    await expect(createPlayerAccount({ ...base, playerId: other, username: name("devon"), guardianEmail: "nope" })).rejects.toBeInstanceOf(AccountError);
    // a spot on another team can't be claimed through this team
    await expect(createPlayerAccount({ ...base, teamId: teamB, playerId: other, username: name("devon") })).rejects.toBeInstanceOf(AccountError);
    expect((await db.select({ id: users.id }).from(users)).length).toBe(before);
  });

  it("lets one account hold a spot on two teams, one spot per team", async () => {
    const { createPlayerAccount, claimSpot, spotsForUser } = await import("@/shared/accounts/server");
    const onA = await addPlayer(teamA, "Tre W");
    const onB = await addPlayer(teamB, "Tre W");
    const secondOnB = await addPlayer(teamB, "Someone Else");
    const { userId } = await createPlayerAccount({ teamId: teamA, playerId: onA, username: name("tre"), password: "correct-horse-4", guardianEmail: "g@example.com" });
    expect(await claimSpot(teamB, onB, userId, db)).toBe(true);
    expect(await claimSpot(teamB, secondOnB, userId, db)).toBe(false);
    // the wrong team for that spot
    expect(await claimSpot(teamA, secondOnB, userId, db)).toBe(false);
    expect((await spotsForUser(userId, db)).map((s) => s.team.id).sort()).toEqual([teamA, teamB].sort());
    // a spot someone holds can't be taken by another account
    const rival = await addPlayer(teamA, "Rival");
    const r = await createPlayerAccount({ teamId: teamA, playerId: rival, username: name("rival"), password: "correct-horse-5", guardianEmail: "g@example.com" });
    expect(await claimSpot(teamB, onB, r.userId, db)).toBe(false);
  });

  it("a coach sets a new password: the old one stops working and sessions end, own team only", async () => {
    const { createPlayerAccount, coachResetPassword } = await import("@/shared/accounts/server");
    const { auth } = await import("@/lib/auth");
    const playerId = await addPlayer(teamA, "Reset Me");
    const { userId } = await createPlayerAccount({ teamId: teamA, playerId, username: name("resetme"), password: "correct-horse-6", guardianEmail: "g@example.com" });
    await auth.api.signInUsername({ body: { username: name("resetme"), password: "correct-horse-6" } });
    expect((await db.select().from(sessions).where(eq(sessions.userId, userId))).length).toBeGreaterThan(0);
    expect(await coachResetPassword(teamB, playerId, db)).toBeNull();
    const fresh = await coachResetPassword(teamA, playerId, db);
    expect(fresh).toMatch(/^[a-z2-9-]{14}$/);
    expect((await db.select().from(sessions).where(eq(sessions.userId, userId))).length).toBe(0);
    await expect(auth.api.signInUsername({ body: { username: name("resetme"), password: "correct-horse-6" } })).rejects.toThrow();
    const ok = await auth.api.signInUsername({ body: { username: name("resetme"), password: fresh! } });
    expect(ok?.user.id).toBe(userId);
  });

  it("never resets a coach's password from the roster", async () => {
    const { coachResetPassword } = await import("@/shared/accounts/server");
    const [p] = await db.insert(players).values({ teamId: teamA, name: "Linked Coach", userId: coachId }).returning();
    expect(await coachResetPassword(teamA, p!.id, db)).toBeNull();
    await db.delete(players).where(eq(players.id, p!.id));
  });

  it("taking the account off a spot frees the name and deletes the unused account", async () => {
    const { createPlayerAccount, unlinkSpot, spotsForUser } = await import("@/shared/accounts/server");
    const playerId = await addPlayer(teamA, "Wrong Kid");
    const { userId } = await createPlayerAccount({ teamId: teamA, playerId, username: name("wrongkid"), password: "correct-horse-7", guardianEmail: "g@example.com" });
    // another team's coach can't unlink it
    expect(await unlinkSpot(teamB, playerId, db)).toBeNull();
    expect((await spotsForUser(userId, db)).length).toBe(1);
    expect(await unlinkSpot(teamA, playerId, db)).toBe(userId);
    expect(await db.select().from(users).where(eq(users.id, userId))).toEqual([]);
    expect(await db.select().from(authAccounts).where(eq(authAccounts.userId, userId))).toEqual([]);
    const [spot] = await db.select().from(players).where(eq(players.id, playerId));
    expect(spot!.userId).toBeNull();
    // and the right kid can now claim it
    await createPlayerAccount({ teamId: teamA, playerId, username: name("rightkid"), password: "correct-horse-8", guardianEmail: "g@example.com" });
  });

  it("deleting a player deletes their account, unless they're still on another team", async () => {
    const { createPlayerAccount, claimSpot } = await import("@/shared/accounts/server");
    const { deletePlayer } = await import("@/shared/roster/server");
    const onA = await addPlayer(teamA, "Leaving");
    const onB = await addPlayer(teamB, "Leaving");
    const { userId } = await createPlayerAccount({ teamId: teamA, playerId: onA, username: name("leaving"), password: "correct-horse-9", guardianEmail: "g@example.com" });
    await claimSpot(teamB, onB, userId, db);
    await deletePlayer(teamA, onA, db);
    expect((await db.select().from(users).where(eq(users.id, userId))).length).toBe(1);
    await deletePlayer(teamB, onB, db);
    expect(await db.select().from(users).where(eq(users.id, userId))).toEqual([]);
  });

  it("a removed player's spot no longer counts", async () => {
    const { createPlayerAccount, spotsForUser } = await import("@/shared/accounts/server");
    const playerId = await addPlayer(teamA, "Removed");
    const { userId } = await createPlayerAccount({ teamId: teamA, playerId, username: name("removed"), password: "correct-horse-10", guardianEmail: "g@example.com" });
    await db.update(players).set({ active: false }).where(and(eq(players.teamId, teamA), eq(players.id, playerId)));
    expect(await spotsForUser(userId, db)).toEqual([]);
  });

  it("a player's account can never join as a coach", async () => {
    const { createPlayerAccount } = await import("@/shared/accounts/server");
    const { joinAsCoach, newCoachInvite } = await import("@/server/coaches");
    const playerId = await addPlayer(teamA, "Sneaky");
    const { userId } = await createPlayerAccount({ teamId: teamA, playerId, username: name("sneaky"), password: "correct-horse-11", guardianEmail: "g@example.com" });
    const code = await newCoachInvite(teamA, db);
    expect(await joinAsCoach(code, userId, db)).toBeNull();
    expect(await db.select().from(teamCoaches).where(and(eq(teamCoaches.teamId, teamA), eq(teamCoaches.userId, userId)))).toEqual([]);
    await db.update(teams).set({ coachInviteCode: null }).where(eq(teams.id, teamA));
  });

  it("nobody can sign up as a player, or with a guardian email, through the public sign-up", async () => {
    const { auth } = await import("@/lib/auth");
    const res = await auth.api.signUpEmail({
      body: { name: "Mallory", email: `mallory${stamp}@x.test`, password: "correct-horse-12", kind: "player", guardianEmail: "x@example.com" } as never,
    }).catch(() => null);
    const [row] = await db.select().from(users).where(eq(users.email, `mallory${stamp}@x.test`));
    if (res) expect(row).toMatchObject({ kind: "staff", guardianEmail: null });
    else expect(row).toBeUndefined();
  });
});

describe("study choice", () => {
  it("only ever picks among the account's own spots", async () => {
    const { resolveSpot, decodeChoice, encodeChoice } = await import("@/server/player-session");
    const a = { player: { id: "11111111-1111-4111-8111-111111111111", positions: ["QB", "S"] } };
    const b = { player: { id: "22222222-2222-4222-8222-222222222222", positions: [] as string[] } };
    expect(resolveSpot([], null)).toBeNull();
    expect(resolveSpot([a, b], null)).toEqual({ spot: a, position: "QB" });
    expect(resolveSpot([a, b], { playerId: b.player.id, position: "" })).toEqual({ spot: b, position: "QB" });
    expect(resolveSpot([a, b], { playerId: a.player.id, position: "S" })).toEqual({ spot: a, position: "S" });
    // a spot that isn't theirs falls back to one that is
    expect(resolveSpot([a], { playerId: b.player.id, position: "WR" })).toEqual({ spot: a, position: "QB" });
    expect(decodeChoice(encodeChoice({ playerId: a.player.id, position: "s;x" }))).toEqual({ playerId: a.player.id, position: "SX" });
    expect(decodeChoice("not-a-uuid:QB")).toBeNull();
    expect(decodeChoice(undefined)).toBeNull();
  });
});
