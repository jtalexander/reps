/**
 * Account rules for every RepWon product. Pure: no database.
 *
 * Coaches and trainers sign in with their own email. Players are minors, so
 * they sign in with a username and never give an email of their own: a parent
 * or guardian's email is kept instead, for password resets and consent.
 */

export const ACCOUNT_KINDS = ["staff", "player", "trainer"] as const;
export type AccountKind = (typeof ACCOUNT_KINDS)[number];

export const USERNAME_MIN = 3;
export const USERNAME_MAX = 20;
export const PASSWORD_MIN = 10;

/** Usernames are compared in lowercase. */
export const normalizeUsername = (raw: string) => raw.trim().toLowerCase();

/** Why a username can't be used, in words a player can act on; null when it's fine. */
export function usernameProblem(raw: string): string | null {
  const u = raw.trim();
  if (u.length < USERNAME_MIN) return `Pick a username with at least ${USERNAME_MIN} letters or numbers.`;
  if (u.length > USERNAME_MAX) return `Keep your username to ${USERNAME_MAX} characters or fewer.`;
  if (!/^[a-zA-Z0-9._-]+$/.test(u)) return "Use only letters, numbers, dots, dashes and underscores. No spaces.";
  if (!/^[a-zA-Z0-9]/.test(u)) return "Start your username with a letter or number.";
  return null;
}

export function passwordProblem(raw: string): string | null {
  if (raw.length < PASSWORD_MIN) return `Use a password with at least ${PASSWORD_MIN} characters.`;
  if (raw.length > 128) return "That password is too long.";
  return null;
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
export const normalizeEmail = (raw: string) => raw.trim().toLowerCase();
export const looksLikeEmail = (raw: string) => raw.trim().length <= 254 && EMAIL.test(raw.trim());

/** `.invalid` never resolves (RFC 2606), so nothing can be delivered to a player's placeholder address. */
const PLACEHOLDER_DOMAIN = "players.repwon.invalid";

/** The address stored on a player's account in place of an email of their own. */
export const placeholderEmail = (username: string) => `${normalizeUsername(username)}@${PLACEHOLDER_DOMAIN}`;
export const isPlaceholderEmail = (email: string) => email.toLowerCase().endsWith(`@${PLACEHOLDER_DOMAIN}`);

/** Whether what someone typed in the sign-in box is an email (coach, trainer) or a username (player). */
export const isEmailLogin = (typed: string) => typed.includes("@");

/** Where a password reset goes: a player's goes to their parent or guardian, never to the placeholder. */
export function resetRecipient(user: { email: string; guardianEmail?: string | null }): string | null {
  if (user.guardianEmail) return user.guardianEmail;
  return isPlaceholderEmail(user.email) ? null : user.email;
}

/** Hide most of an address when telling someone where a reset went: "j•••@gmail.com". */
export function maskEmail(email: string): string {
  const [local, domain] = email.split("@");
  if (!local || !domain) return "•••";
  return `${local[0]}•••@${domain}`;
}

/** A short password a coach can read out; the player changes it after signing in. */
export function temporaryPassword(random: (max: number) => number): string {
  // no look-alikes (0/O, 1/l/I)
  const alphabet = "abcdefghjkmnpqrstuvwxyz23456789";
  let out = "";
  for (let i = 0; i < 12; i++) out += alphabet[random(alphabet.length)];
  return `${out.slice(0, 4)}-${out.slice(4, 8)}-${out.slice(8)}`;
}
