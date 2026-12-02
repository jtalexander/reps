/**
 * Accounts for every RepWon product: one sign-in system for coaches, players
 * and trainers. What an account can do comes from what it is linked to: a
 * coach's seat on a team, a roster spot, or (Prospect) a trainer's grants.
 *
 * A player claims the roster spot a coach made for them: the join code gets
 * them to the roster, they pick their name once, and from then on the spot is
 * theirs alone. Coaches can take the account off a spot, or set a new password.
 */
import "server-only";
import { randomInt } from "node:crypto";
import { and, asc, desc, eq, inArray, isNotNull, isNull, ne, sql } from "drizzle-orm";
import { db, type Db } from "@/db";
import { authAccounts, players, sessions, teams, users } from "@/db/schema";
import { auth } from "@/lib/auth";
import { emailConfigured, sendEmail } from "@/lib/email";
import {
  isEmailLogin,
  looksLikeEmail,
  normalizeEmail,
  normalizeUsername,
  passwordProblem,
  placeholderEmail,
  resetRecipient,
  temporaryPassword,
  usernameProblem,
  type AccountKind,
} from "./rules";

export type Spot = { player: typeof players.$inferSelect; team: typeof teams.$inferSelect };

/** Thrown with words that can be shown to the person as they are. */
export class AccountError extends Error {}

/** Every active roster spot this account holds, across teams. */
export async function spotsForUser(userId: string, database: Db = db): Promise<Spot[]> {
  return database
    .select({ player: players, team: teams })
    .from(players)
    .innerJoin(teams, eq(teams.id, players.teamId))
    .where(and(eq(players.userId, userId), eq(players.active, true)))
    .orderBy(asc(teams.name));
}

export async function accountKind(userId: string, database: Db = db): Promise<AccountKind | null> {
  const [row] = await database.select({ kind: users.kind }).from(users).where(eq(users.id, userId));
  return row?.kind ?? null;
}

export async function usernameTaken(username: string, database: Db = db): Promise<boolean> {
  const [row] = await database
    .select({ id: users.id })
    .from(users)
    .where(eq(users.username, normalizeUsername(username)));
  return Boolean(row);
}

/**
 * Whether a player account already gives this parent or guardian email. A player
 * keeps one account for every team, so a match usually means "sign in instead";
 * it can also be a brother or sister, so it is a question, never a block.
 */
export async function guardianHasPlayerAccount(email: string, database: Db = db): Promise<boolean> {
  if (!looksLikeEmail(email)) return false;
  const [row] = await database
    .select({ id: users.id })
    .from(users)
    .where(and(eq(users.kind, "player"), eq(users.guardianEmail, normalizeEmail(email))))
    .limit(1);
  return Boolean(row);
}

/**
 * Give a roster spot to an account, if nobody holds it. One statement, so two
 * people tapping the same name at once can't both get it.
 */
export async function claimSpot(teamId: string, playerId: string, userId: string, database: Db = db): Promise<boolean> {
  // an account holds at most one spot per team
  const [mine] = await database
    .select({ id: players.id })
    .from(players)
    .where(and(eq(players.teamId, teamId), eq(players.userId, userId)));
  if (mine) return mine.id === playerId;
  const rows = await database
    .update(players)
    .set({ userId })
    .where(and(eq(players.teamId, teamId), eq(players.id, playerId), eq(players.active, true), isNull(players.userId)))
    .returning({ id: players.id });
  if (rows.length !== 1) return false;
  await claimProgramSpots(teamId, playerId, userId, database);
  // the coach's parent email for this spot goes on the account, where resets are sent
  const [roster] = await database.select({ email: players.guardianEmail }).from(players).where(and(eq(players.teamId, teamId), eq(players.id, playerId)));
  if (roster?.email) await setAccountGuardian(userId, roster.email, database);
  // a new team starts from the class year the player's other teams have, unless the coach already set one
  const [prior] = await database
    .select({ classYear: players.classYear })
    .from(players)
    .where(and(eq(players.userId, userId), ne(players.id, playerId), isNotNull(players.classYear)))
    .orderBy(desc(players.active), desc(players.updatedAt))
    .limit(1);
  if (prior?.classYear) {
    await database
      .update(players)
      .set({ classYear: prior.classYear })
      .where(and(eq(players.teamId, teamId), eq(players.id, playerId), isNull(players.classYear)));
  }
  return true;
}

/** The kid's other spots in the same program (JV and Varsity) go with the one they claimed. */
async function claimProgramSpots(teamId: string, playerId: string, userId: string, database: Db) {
  const [spot] = await database
    .select({ personId: players.personId, programId: teams.programId })
    .from(players)
    .innerJoin(teams, eq(teams.id, players.teamId))
    .where(and(eq(players.teamId, teamId), eq(players.id, playerId)));
  if (!spot) return;
  const others = await database
    .select({ id: players.id, teamId: players.teamId })
    .from(players)
    .innerJoin(teams, eq(teams.id, players.teamId))
    .where(and(eq(players.personId, spot.personId), eq(teams.programId, spot.programId), ne(players.id, playerId), isNull(players.userId)));
  for (const o of others) {
    // one spot per team per account: skip a team where this account already holds another spot
    const [held] = await database.select({ id: players.id }).from(players).where(and(eq(players.teamId, o.teamId), eq(players.userId, userId)));
    if (!held) await database.update(players).set({ userId }).where(and(eq(players.teamId, o.teamId), eq(players.id, o.id), isNull(players.userId)));
  }
}

/** The parent email on a player account, where password resets go. Set only by the server, from the roster. */
export async function setAccountGuardian(userId: string, email: string, database: Db = db): Promise<void> {
  if (!looksLikeEmail(email)) return;
  await database
    .update(users)
    .set({ guardianEmail: normalizeEmail(email) })
    .where(and(eq(users.id, userId), eq(users.kind, "player")));
}

export interface NewPlayerAccount {
  teamId: string;
  playerId: string;
  username: string;
  password: string;
  guardianEmail: string;
}

/**
 * A player's account, made the moment they claim their roster spot. The
 * account's name is the roster name (first name and last initial); the only
 * email kept is the parent or guardian's. Signs the player in when called
 * from a request.
 */
export async function createPlayerAccount(input: NewPlayerAccount, database: Db = db): Promise<{ userId: string }> {
  const problem = usernameProblem(input.username) ?? passwordProblem(input.password);
  if (problem) throw new AccountError(problem);
  const username = normalizeUsername(input.username);

  const [spot] = await database
    .select({ player: players, team: teams })
    .from(players)
    .innerJoin(teams, eq(teams.id, players.teamId))
    .where(and(eq(players.teamId, input.teamId), eq(players.id, input.playerId), eq(players.active, true)));
  if (!spot) throw new AccountError("That player isn't on the roster. Ask your coach.");
  // the parent email the coach has on file wins: a player never sets their own parent's address
  input = { ...input, guardianEmail: spot.player.guardianEmail ?? input.guardianEmail };
  if (!looksLikeEmail(input.guardianEmail)) throw new AccountError("Enter a parent or guardian's email address.");
  if (spot.player.userId) throw new AccountError("Someone already made an account for that name. If it's you, sign in. If it isn't, tell your coach.");
  if (await usernameTaken(username, database)) throw new AccountError("That username is taken. Try another one.");

  let userId: string;
  try {
    const res = await auth.api.signUpEmail({
      body: { name: spot.player.name, email: placeholderEmail(username), password: input.password, username, displayUsername: input.username.trim() },
    });
    userId = res.user.id;
  } catch (err) {
    throw new AccountError(err instanceof Error && /username/i.test(err.message) ? "That username is taken. Try another one." : "We couldn't make that account. Try again.");
  }
  await database
    .update(users)
    .set({ kind: "player", guardianEmail: normalizeEmail(input.guardianEmail) })
    .where(eq(users.id, userId));

  if (!(await claimSpot(input.teamId, input.playerId, userId, database))) {
    // someone else got the spot between the check and the claim: leave nothing behind
    await database.delete(users).where(eq(users.id, userId));
    throw new AccountError("Someone just made an account for that name. If it wasn't you, tell your coach.");
  }

  // tell the parent an account exists (nothing is sent until email is set up on the host)
  await sendEmail({
    to: normalizeEmail(input.guardianEmail),
    subject: `${spot.player.name} joined ${spot.team.name} on RepWon`,
    text: [
      `${spot.player.name} made a RepWon account to study with ${spot.team.name}, and gave this address as their parent or guardian.`,
      "",
      "RepWon is where the team learns its playbook. We keep your child's name as the coach entered it, their username, and what they do in the app. We keep this email address so you can reset their password, and nothing else about you.",
      "",
      "If this wasn't your child, or you'd like the account removed, tell the team's coach: they can delete it and everything in it.",
    ].join("\n"),
  });
  return { userId };
}

/** Take the account off a roster spot (the wrong kid claimed it, or a player left). Their answers stay with the spot. */
export async function unlinkSpot(teamId: string, playerId: string, database: Db = db): Promise<string | null> {
  const [row] = await database
    .select({ userId: players.userId, personId: players.personId, programId: teams.programId })
    .from(players)
    .innerJoin(teams, eq(teams.id, players.teamId))
    .where(and(eq(players.teamId, teamId), eq(players.id, playerId)));
  if (!row?.userId) return null;
  // the same kid's spots on the program's other teams were claimed with it: they come off too
  const programTeams = await database.select({ id: teams.id }).from(teams).where(eq(teams.programId, row.programId));
  await database
    .update(players)
    .set({ userId: null })
    .where(and(eq(players.personId, row.personId), eq(players.userId, row.userId), inArray(players.teamId, programTeams.map((t) => t.id))));
  await deleteAccountIfUnused(row.userId, database);
  return row.userId;
}

/**
 * A player account with no roster spot left has no reason to exist: delete
 * it, so removing a player really removes everything about them. Coach and
 * trainer accounts are never touched.
 */
export async function deleteAccountIfUnused(userId: string, database: Db = db): Promise<boolean> {
  const [user] = await database.select({ kind: users.kind }).from(users).where(eq(users.id, userId));
  if (user?.kind !== "player") return false;
  const [left] = await database
    .select({ n: sql<number>`count(*)::int` })
    .from(players)
    .where(eq(players.userId, userId));
  if ((left?.n ?? 0) > 0) return false;
  await database.delete(users).where(eq(users.id, userId));
  return true;
}

/** The accounts on a team's roster, for the coach: who has claimed their spot. */
export async function rosterAccounts(teamId: string, database: Db = db) {
  const rows = await database
    .select({ playerId: players.id, userId: users.id, username: users.displayUsername, guardianEmail: users.guardianEmail })
    .from(players)
    .innerJoin(users, eq(users.id, players.userId))
    .where(eq(players.teamId, teamId));
  return new Map(rows.map((r) => [r.playerId, r]));
}

async function setPassword(userId: string, password: string, database: Db) {
  const ctx = await auth.$context;
  const hash = await ctx.password.hash(password);
  await database
    .update(authAccounts)
    .set({ password: hash })
    .where(and(eq(authAccounts.userId, userId), eq(authAccounts.providerId, "credential")));
  // signed out everywhere: whoever knew the old password is out
  await database.delete(sessions).where(eq(sessions.userId, userId));
}

/**
 * A coach sets a new password for the player on a roster spot and reads it to
 * them. Only for the team's own players, and only for player accounts.
 */
export async function coachResetPassword(teamId: string, playerId: string, database: Db = db): Promise<string | null> {
  const [row] = await database
    .select({ userId: users.id, kind: users.kind })
    .from(players)
    .innerJoin(users, eq(users.id, players.userId))
    .where(and(eq(players.teamId, teamId), eq(players.id, playerId)));
  if (!row || row.kind !== "player") return null;
  const password = temporaryPassword(randomInt);
  await setPassword(row.userId, password, database);
  return password;
}

/**
 * Start a password reset from what someone typed in the sign-in box. Always
 * resolves the same way, so it can't be used to find out who has an account.
 * A player's reset link goes to their parent or guardian.
 */
export async function requestReset(typed: string, database: Db = db): Promise<void> {
  if (!emailConfigured()) return;
  const login = typed.trim();
  if (!login) return;
  let email = normalizeEmail(login);
  if (!isEmailLogin(login)) {
    const [user] = await database
      .select({ email: users.email, guardianEmail: users.guardianEmail })
      .from(users)
      .where(eq(users.username, normalizeUsername(login)));
    if (!user || !resetRecipient(user)) return;
    email = user.email;
  }
  try {
    await auth.api.requestPasswordReset({ body: { email, redirectTo: "/reset" } });
  } catch (err) {
    console.error("password reset request failed", err);
  }
}
