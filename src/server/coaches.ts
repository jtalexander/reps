/**
 * More than one coach per team. The owner shares an invite link; anyone who
 * signs in through it becomes a coach on the team. Coaches can do everything
 * on the team except manage coaches and delete all player data (owner only).
 */
import { randomBytes } from "node:crypto";
import { and, asc, eq, ne } from "drizzle-orm";
import { db, type Db } from "@/db";
import { teamCoaches, teams, users } from "@/db/schema";

export async function listCoaches(teamId: string, database: Db = db) {
  return database
    .select({ userId: users.id, name: users.name, email: users.email, role: teamCoaches.role, title: teamCoaches.title, since: teamCoaches.createdAt })
    .from(teamCoaches)
    .innerJoin(users, eq(users.id, teamCoaches.userId))
    .where(eq(teamCoaches.teamId, teamId))
    .orderBy(asc(teamCoaches.createdAt));
}

/** Roles an invite link can give. Never the head coach: that seat is handed over, not joined. */
export const INVITE_ROLES = ["coach", "coordinator", "admin", "viewer"] as const;
export type InviteRole = (typeof INVITE_ROLES)[number];
export const asInviteRole = (v: unknown): InviteRole => ((INVITE_ROLES as readonly unknown[]).includes(v) ? (v as InviteRole) : "coach");

/** A fresh invite link code for the given role (the old link stops working). */
export async function newCoachInvite(teamId: string, database: Db = db, role: InviteRole = "coach") {
  const code = randomBytes(12).toString("base64url");
  await database
    .update(teams)
    .set({ coachInviteCode: code, coachInviteRole: asInviteRole(role) })
    .where(eq(teams.id, teamId));
  return code;
}

/** What a coach does on the staff ("Offensive Coordinator", "RB Coach"). A label only: it changes nothing they can do. */
export async function setCoachTitle(teamId: string, userId: string, title: string, database: Db = db) {
  await database
    .update(teamCoaches)
    .set({ title: title.trim().slice(0, 40) })
    .where(and(eq(teamCoaches.teamId, teamId), eq(teamCoaches.userId, userId)));
}

export async function stopCoachInvite(teamId: string, database: Db = db) {
  await database.update(teams).set({ coachInviteCode: null }).where(eq(teams.id, teamId));
}

/** Join a team as a coach through its invite link. Returns the team id, or null for a dead link. */
export async function joinAsCoach(code: string, userId: string, database: Db = db) {
  if (!/^[A-Za-z0-9_-]{8,64}$/.test(code)) return null;
  const [team] = await database.select({ id: teams.id, role: teams.coachInviteRole }).from(teams).where(eq(teams.coachInviteCode, code));
  if (!team) return null;
  // a player's account can never coach, whatever link it opens
  const [user] = await database.select({ kind: users.kind }).from(users).where(eq(users.id, userId));
  if (!user || user.kind === "player") return null;
  await database.insert(teamCoaches).values({ teamId: team.id, userId, role: asInviteRole(team.role) }).onConflictDoNothing();
  return team.id;
}

/** The owner removes a coach (never the owner). */
export async function removeCoach(teamId: string, userId: string, database: Db = db) {
  await database.delete(teamCoaches).where(and(eq(teamCoaches.teamId, teamId), eq(teamCoaches.userId, userId), ne(teamCoaches.role, "owner")));
}
