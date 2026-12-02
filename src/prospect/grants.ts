/**
 * What an outside trainer may do. Pure. A trainer's access is always to one
 * player, to strength and/or speed data only, and only while the grant is
 * accepted, unexpired and not revoked.
 */
import type { Category } from "./metrics";

export interface Grant {
  userId: string | null;
  scopes: readonly Category[];
  canLog: boolean;
  canVerify: boolean;
  /** YYYY-MM-DD, the last day of access */
  expiresOn: string | null;
  acceptedAt: Date | string | null;
  revokedAt: Date | string | null;
}

export type GrantState = "invited" | "live" | "expired" | "revoked";

export function grantState(g: Pick<Grant, "acceptedAt" | "revokedAt" | "expiresOn" | "userId">, today: string): GrantState {
  if (g.revokedAt) return "revoked";
  if (g.expiresOn && g.expiresOn < today) return "expired";
  return g.userId && g.acceptedAt ? "live" : "invited";
}

export type TrainerAction = "view" | "log" | "verify";

/** Whether this user may do this to this kind of data under this grant, today. */
export function grantAllows(g: Grant, userId: string, action: TrainerAction, category: Category, today: string): boolean {
  if (g.userId !== userId || grantState(g, today) !== "live") return false;
  if (!g.scopes.includes(category)) return false;
  if (action === "log") return g.canLog;
  if (action === "verify") return g.canVerify;
  return true;
}

export const cleanScopes = (raw: readonly string[]): Category[] => (["strength", "speed"] as const).filter((c) => raw.includes(c));
