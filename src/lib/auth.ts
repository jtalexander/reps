import "server-only";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { nextCookies } from "better-auth/next-js";
import { username } from "better-auth/plugins";
import { db } from "@/db";
import { authAccounts, sessions, users, verifications } from "@/db/schema";
import { PASSWORD_MIN, USERNAME_MAX, USERNAME_MIN, resetRecipient, usernameProblem } from "@/shared/accounts/rules";
import { sendEmail } from "./email";

/** The public origin of this deployment (BETTER_AUTH_URL, else Netlify's URL). */
export function appBaseUrl(): string {
  const netlify = process.env.CONTEXT === "production" ? process.env.URL : process.env.DEPLOY_PRIME_URL;
  return (process.env.BETTER_AUTH_URL ?? netlify ?? process.env.URL ?? "http://localhost:3500").replace(/\/$/, "");
}

const trustedOrigins = [process.env.URL, process.env.DEPLOY_PRIME_URL, process.env.DEPLOY_URL].filter(
  (v): v is string => Boolean(v),
);

export const auth = betterAuth({
  appName: "Reps",
  baseURL: appBaseUrl(),
  secret: process.env.BETTER_AUTH_SECRET,
  trustedOrigins,
  database: drizzleAdapter(db, {
    provider: "pg",
    schema: { user: users, session: sessions, account: authAccounts, verification: verifications },
  }),
  account: { fields: { accountId: "providerAccountId" } },
  user: {
    additionalFields: {
      // set by the server only (shared/accounts/server.ts): nobody can sign up as a kind of their choosing
      kind: { type: "string", required: false, defaultValue: "staff", input: false },
      guardianEmail: { type: "string", required: false, input: false },
    },
  },
  emailAndPassword: {
    enabled: true,
    minPasswordLength: PASSWORD_MIN,
    autoSignIn: true,
    revokeSessionsOnPasswordReset: true,
    /** A player's link goes to their parent or guardian; a player with none on file asks their coach instead. */
    sendResetPassword: async ({ user, url }) => {
      const to = resetRecipient(user as { email: string; guardianEmail?: string | null });
      if (!to) return;
      const who = to === user.email ? "your" : `${user.name}'s`;
      await sendEmail({
        to,
        subject: "Reset a RepWon password",
        text: [`Someone asked to reset ${who} RepWon password.`, "", `Choose a new one here (the link works for an hour):`, url, "", "If nobody asked for this, ignore this email: the password stays as it is."].join("\n"),
      });
    },
  },
  advanced: {
    database: { generateId: "uuid" },
    cookiePrefix: "reps",
  },
  // nextCookies goes last: it writes the cookies the other plugins set
  plugins: [username({ minUsernameLength: USERNAME_MIN, maxUsernameLength: USERNAME_MAX, usernameValidator: (u) => usernameProblem(u) === null }), nextCookies()],
});
