/**
 * Outside trainers. Staff grant a trainer access to one player's strength
 * and/or speed data; the trainer accepts with their own account. A trainer
 * is never a coach: everything they reach goes through a grant checked here.
 * Server only.
 */
import "server-only";
import { randomBytes } from "node:crypto";
import { and, desc, eq, isNull } from "drizzle-orm";
import { db, players, teams, type Db } from "@/shared/db";
import { cleanScopes, grantAllows, grantState, type TrainerAction } from "../grants";
import type { Category } from "../metrics";
import { prospectTrainerGrants } from "../db/schema";
import { ProspectError, isId } from "./profiles";

export type TrainerGrant = typeof prospectTrainerGrants.$inferSelect;
export const today = () => new Date().toISOString().slice(0, 10);

export interface GrantInput {
  trainerName: string;
  organization: string;
  scopes: string[];
  canLog: boolean;
  canVerify: boolean;
  expiresOn: string | null;
}

/** Give a trainer access to one player. Returns the secret for the trainer's invite link. */
export async function createGrant(teamId: string, playerId: string, input: GrantInput, grantedBy: string, database: Db = db): Promise<string> {
  const [player] = isId(playerId)
    ? await database
        .select({ id: players.id })
        .from(players)
        .where(and(eq(players.teamId, teamId), eq(players.id, playerId), eq(players.active, true)))
    : [];
  if (!player) throw new ProspectError("That player isn't on this team.");
  const trainerName = input.trainerName.trim().slice(0, 80);
  const scopes = cleanScopes(input.scopes);
  if (!trainerName) throw new ProspectError("Type the trainer's name.");
  if (scopes.length === 0) throw new ProspectError("Pick strength, speed or both.");
  const expiresOn = input.expiresOn && /^\d{4}-\d{2}-\d{2}$/.test(input.expiresOn) ? input.expiresOn : null;
  const inviteCode = randomBytes(18).toString("base64url");
  await database.insert(prospectTrainerGrants).values({ teamId, playerId, inviteCode, trainerName, organization: input.organization.trim().slice(0, 80), scopes, canLog: input.canLog, canVerify: input.canVerify, grantedBy, expiresOn });
  return inviteCode;
}

export async function revokeGrant(teamId: string, grantId: string, database: Db = db) {
  if (!isId(grantId)) return;
  await database
    .update(prospectTrainerGrants)
    .set({ revokedAt: new Date(), inviteCode: null })
    .where(and(eq(prospectTrainerGrants.teamId, teamId), eq(prospectTrainerGrants.id, grantId)));
}

export async function listGrants(teamId: string, playerId: string, database: Db = db): Promise<TrainerGrant[]> {
  if (!isId(playerId)) return [];
  return database
    .select()
    .from(prospectTrainerGrants)
    .where(and(eq(prospectTrainerGrants.teamId, teamId), eq(prospectTrainerGrants.playerId, playerId)))
    .orderBy(desc(prospectTrainerGrants.createdAt));
}

/** What an invite link refers to, for the page that shows it before the trainer accepts. */
export async function grantByInvite(code: string, database: Db = db) {
  if (!/^[A-Za-z0-9_-]{16,64}$/.test(code)) return null;
  const [row] = await database
    .select({ grant: prospectTrainerGrants, playerName: players.name, teamName: teams.name })
    .from(prospectTrainerGrants)
    .innerJoin(players, and(eq(players.id, prospectTrainerGrants.playerId), eq(players.teamId, prospectTrainerGrants.teamId)))
    .innerJoin(teams, eq(teams.id, prospectTrainerGrants.teamId))
    .where(eq(prospectTrainerGrants.inviteCode, code));
  if (!row || grantState(row.grant, today()) !== "invited") return null;
  return row;
}

/** The trainer accepts with their account. The link works once. */
export async function acceptGrant(code: string, userId: string, database: Db = db): Promise<string | null> {
  const found = await grantByInvite(code, database);
  if (!found) return null;
  const rows = await database
    .update(prospectTrainerGrants)
    .set({ userId, acceptedAt: new Date(), inviteCode: null })
    .where(and(eq(prospectTrainerGrants.id, found.grant.id), eq(prospectTrainerGrants.inviteCode, code), isNull(prospectTrainerGrants.userId)))
    .returning({ id: prospectTrainerGrants.id });
  return rows[0]?.id ?? null;
}

/** The players a trainer can reach right now. */
export async function grantsForTrainer(userId: string, database: Db = db) {
  const rows = await database
    .select({ grant: prospectTrainerGrants, playerName: players.name, positions: players.positions, active: players.active, teamName: teams.name })
    .from(prospectTrainerGrants)
    .innerJoin(players, and(eq(players.id, prospectTrainerGrants.playerId), eq(players.teamId, prospectTrainerGrants.teamId)))
    .innerJoin(teams, eq(teams.id, prospectTrainerGrants.teamId))
    .where(eq(prospectTrainerGrants.userId, userId))
    .orderBy(players.name);
  const day = today();
  return rows.filter((r) => r.active && grantState(r.grant, day) === "live");
}

/**
 * The trainer's live grant, or null. Looked up by grant id AND user id, so a
 * trainer can never open another trainer's grant or a player they weren't given.
 */
export async function trainerGrant(grantId: string, userId: string, database: Db = db) {
  if (!isId(grantId)) return null;
  return (await grantsForTrainer(userId, database)).find((r) => r.grant.id === grantId) ?? null;
}

/** Whether the trainer may do this to this kind of data under this grant. */
export const trainerMay = (grant: TrainerGrant, userId: string, action: TrainerAction, category: Category) =>
  grantAllows({ ...grant, scopes: cleanScopes(grant.scopes) }, userId, action, category, today());
