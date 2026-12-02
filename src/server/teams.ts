import "server-only";
import { randomInt } from "node:crypto";
import { and, asc, eq } from "drizzle-orm";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { db, type Db } from "@/db";
import { programs, teamCoaches, teams } from "@/db/schema";
import { teamProducts, teamRolePermissions } from "@/shared/db/access-schema";
import { auth } from "@/lib/auth";
import type { Level } from "@/domain/readiness";
import { ACCOUNT_KINDS, type AccountKind } from "@/shared/accounts/rules";

export type Team = typeof teams.$inferSelect;
export type SessionUser = { id: string; name: string; email: string; kind: AccountKind };

export async function getSessionUser(): Promise<SessionUser | null> {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) return null;
  const { id, name, email, kind } = session.user;
  return { id, name, email, kind: (ACCOUNT_KINDS as readonly string[]).includes(kind ?? "") ? (kind as AccountKind) : "staff" };
}

/** A signed-in coach, trainer or RepWon admin. Player accounts belong to minors and never reach coach pages. */
export async function requireUser(next = "/coach"): Promise<SessionUser> {
  const user = await getSessionUser();
  if (!user) redirect(`/sign-in?next=${encodeURIComponent(next)}`);
  if (user.kind === "player") redirect("/study");
  return user;
}

/** The team, if this user coaches it; 404 otherwise (never reveal other teams). */
export async function requireCoach(teamId: string): Promise<{ user: SessionUser; team: Team; role: "owner" | "admin" | "coordinator" | "coach" | "viewer" }> {
  const user = await requireUser(`/t/${teamId}`);
  if (!/^[0-9a-f-]{36}$/i.test(teamId)) notFound();
  const row = await db
    .select({ team: teams, role: teamCoaches.role })
    .from(teams)
    .innerJoin(teamCoaches, and(eq(teamCoaches.teamId, teams.id), eq(teamCoaches.userId, user.id)))
    .where(eq(teams.id, teamId))
    .limit(1);
  if (!row[0]) notFound();
  return { user, team: row[0].team, role: row[0].role };
}

export async function teamsForUser(userId: string): Promise<Team[]> {
  const rows = await db
    .select({ team: teams })
    .from(teams)
    .innerJoin(teamCoaches, eq(teamCoaches.teamId, teams.id))
    .where(eq(teamCoaches.userId, userId))
    .orderBy(asc(teams.name));
  return rows.map((r) => r.team);
}

const ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
export function newJoinCode(): string {
  let s = "";
  for (let i = 0; i < 6; i++) s += ALPHABET[randomInt(ALPHABET.length)];
  return s;
}

/** A new team: its own program, or (programId) another team in an existing program. */
export async function createTeam(database: Db, userId: string, name: string, level: Level, programId?: string): Promise<Team> {
  // A coach the admin already approved (owns a team with AI on) doesn't wait again.
  const [vetted] = await database
    .select({ id: teams.id })
    .from(teams)
    .innerJoin(teamCoaches, and(eq(teamCoaches.teamId, teams.id), eq(teamCoaches.userId, userId), eq(teamCoaches.role, "owner")))
    .where(eq(teams.aiAccess, "on"))
    .limit(1);
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      return await database.transaction(async (tx) => {
        const program = programId ?? (await tx.insert(programs).values({ name }).returning({ id: programs.id }))[0]!.id;
        const [team] = await tx.insert(teams).values({ programId: program, name, level, joinCode: newJoinCode(), aiAccess: vetted ? "on" : "pending" }).returning();
        await tx.insert(teamCoaches).values({ teamId: team!.id, userId, role: "owner" });
        return team!;
      });
    } catch (err) {
      const constraint = (err as { cause?: { constraint?: string } }).cause?.constraint;
      if (constraint !== "teams_join_code_unique") throw err;
    }
  }
  throw new Error("Could not create a unique join code. Try again.");
}

export function normalizeJoinCode(code: string): string {
  return code.toUpperCase().replace(/[^A-Z0-9]/g, "");
}

/**
 * Add a team to this team's program (JV Blue next to Varsity). The new team
 * starts with this team's set-up: terminology, naming rules, route tree,
 * blocking, formations, preferences, AI access, the school's products and the
 * role permissions. Not its plays (the program playbook comes later). The coach
 * who adds it is its head coach; other coaches are added to it as today.
 */
export async function addTeamToProgram(fromTeamId: string, userId: string, name: string, database: Db = db, renameThis?: string): Promise<Team> {
  const tidy = (v: string) => v.replace(/\s+/g, " ").trim().slice(0, 60);
  const clean = tidy(name);
  if (!clean) throw new Error("Name the team, like JV or Freshman Blue.");
  const [from] = await database.select().from(teams).where(eq(teams.id, fromTeamId));
  if (!from) throw new Error("That team wasn't found.");
  // the first team added usually turns this one into "Varsity"; the program keeps the school's name
  const thisName = tidy(renameThis ?? "");
  if (thisName && thisName !== from.name) await database.update(teams).set({ name: thisName }).where(eq(teams.id, fromTeamId));
  const team = await createTeam(database, userId, clean, from.level, from.programId);
  await database
    .update(teams)
    .set({
      terms: from.terms,
      naming: from.naming,
      namingApprovedAt: from.namingApprovedAt,
      allowFlip: from.allowFlip,
      groupFronts: from.groupFronts,
      aiBudgetUsd: from.aiBudgetUsd,
      aiAccess: from.aiAccess,
      shareAnswers: from.shareAnswers,
      libraryStyles: from.libraryStyles,
      routeTree: from.routeTree,
      blocking: from.blocking,
      formations: from.formations,
    })
    .where(eq(teams.id, team.id));
  const products = await database.select().from(teamProducts).where(eq(teamProducts.teamId, fromTeamId));
  if (products.length) await database.insert(teamProducts).values(products.map((p) => ({ ...p, teamId: team.id })));
  const perms = await database.select().from(teamRolePermissions).where(eq(teamRolePermissions.teamId, fromTeamId));
  if (perms.length) await database.insert(teamRolePermissions).values(perms.map((p) => ({ ...p, teamId: team.id })));
  const [made] = await database.select().from(teams).where(eq(teams.id, team.id));
  return made!;
}
