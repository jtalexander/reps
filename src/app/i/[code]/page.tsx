import Link from "next/link";
import { getSessionUser } from "@/server/teams";
import { PASSWORD_MIN, USERNAME_MAX, USERNAME_MIN } from "@/shared/accounts/rules";
import { inviteByCode } from "@/shared/roster/invites";
import { programOf, programSpots } from "@/shared/roster/program";
import { claimWithInviteAction, createAccountFromInviteAction } from "./actions";

export const metadata = { title: "Join your team" };

/** "parent.smith@example.com" -> "pa••••@example.com": enough for a family to recognise it, not enough to read it off a shared screen. */
function maskEmail(email: string): string {
  const [user = "", domain = ""] = email.split("@");
  return `${user.slice(0, 2)}${"•".repeat(Math.max(2, Math.min(6, user.length - 2)))}@${domain}`;
}

const WHY: Record<string, string> = {
  unknown: "This link doesn't work. Check that you copied all of it, or ask your coach for your link.",
  used: "This link was already used to make an account. Sign in with your username, or ask your coach if that wasn't you.",
  cancelled: "This link was replaced or cancelled. Ask your coach for your new link.",
  expired: "This link has expired. Ask your coach for a new one.",
  claimed: "This name already has an account. Sign in, or ask your coach if that wasn't you.",
  removed: "You're not on this team's roster right now. Ask your coach.",
};

/** A player's own invite link: make an account for this roster spot, or add it to the account they have. */
export default async function Invite({ params, searchParams }: PageProps<"/i/[code]">) {
  const { code } = await params;
  const { e, u, g, dup } = await searchParams;
  const found = await inviteByCode(code);
  const user = await getSessionUser();
  const text = (v: unknown) => (typeof v === "string" ? v : "");

  if (!found.ok) {
    return (
      <main className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center gap-4 px-4 py-12">
        <h1 className="text-4xl">Join your team</h1>
        <p>{WHY[found.reason]}</p>
        <Link className="btn btn-outline self-start" href="/sign-in?next=/study">
          Sign in
        </Link>
      </main>
    );
  }

  const { team, player } = found;
  // in a program, the link covers every team the kid is on
  const program = await programOf(team.id);
  const theirs = program && program.teams.length > 1 ? new Set((await programSpots(team.id)).filter((s) => s.personId === player.personId && s.active).map((s) => s.teamId)) : null;
  const teamLabel = theirs && program ? `${program.name}: ${program.teams.filter((t) => theirs.has(t.id)).map((t) => t.name).join(", ")}` : team.name;
  const error = typeof e === "string" && e ? <p className="rounded-lg bg-bad-bg px-3 py-2 text-sm text-bad">{e}</p> : null;

  if (user) {
    return (
      <main className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center gap-4 px-4 py-12">
        <p className="eyebrow">{teamLabel}</p>
        <h1 className="text-4xl">{player.name}</h1>
        {user.kind === "player" ? (
          <form action={claimWithInviteAction.bind(null, code)} className="flex flex-col gap-3">
            <p>
              You&apos;re signed in as <b>{user.name}</b>. Add {team.name} to this account?
            </p>
            {error}
            <button className="btn btn-accent self-start">Add {team.name}</button>
          </form>
        ) : (
          <p>This link is for a player. You&apos;re signed in as a coach: open it on the player&apos;s phone, or sign out first.</p>
        )}
        <p className="text-sm text-muted">Not {user.name}? Sign out, then open the link again.</p>
      </main>
    );
  }

  return (
    <main className="mx-auto flex w-full max-w-sm flex-1 flex-col gap-5 px-4 py-8">
      <div>
        <p className="eyebrow">{teamLabel}</p>
        <h1 className="mt-1 text-4xl">{player.name}, make your account</h1>
        <p className="mt-2 text-sm text-muted">This link is just for you and works once. You&apos;ll sign in with your username and password after this.</p>
      </div>
      <form action={createAccountFromInviteAction.bind(null, code)} className="flex flex-col gap-4">
        <div>
          <label className="label" htmlFor="username">
            Username
          </label>
          <input
            id="username"
            name="username"
            className="input"
            defaultValue={text(u)}
            minLength={USERNAME_MIN}
            maxLength={USERNAME_MAX}
            pattern="[a-zA-Z0-9][a-zA-Z0-9._\-]*"
            autoComplete="username"
            autoCapitalize="none"
            spellCheck={false}
            required
          />
          <p className="mt-1 text-xs text-muted">Letters and numbers. Don&apos;t use your full name.</p>
        </div>
        <div>
          <label className="label" htmlFor="password">
            Password <span className="normal-case">({PASSWORD_MIN}+ characters)</span>
          </label>
          <input id="password" name="password" type="password" className="input" minLength={PASSWORD_MIN} autoComplete="new-password" required />
        </div>
        {player.guardianEmail ? (
          <div>
            <p className="label">A parent or guardian&apos;s email</p>
            <p className="text-sm">
              Your coach has <b>{maskEmail(player.guardianEmail)}</b> on file. We tell them you joined, and it&apos;s where a password reset goes. Only your coach can change it.
            </p>
          </div>
        ) : (
          <div>
            <label className="label" htmlFor="guardianEmail">
              A parent or guardian&apos;s email
            </label>
            <input id="guardianEmail" name="guardianEmail" type="email" className="input" defaultValue={text(g)} autoComplete="off" required />
            <p className="mt-1 text-xs text-muted">Not yours. We tell them you joined, and it&apos;s where a password reset goes. Your coach checks it.</p>
          </div>
        )}
        {dup === "1" && (
          <div className="flex flex-col gap-2 rounded-lg bg-bad-bg px-3 py-2 text-sm">
            <p>
              That parent email is already on a RepWon player account. If it&apos;s yours from another team,{" "}
              <Link className="font-semibold underline" href={`/sign-in?next=${encodeURIComponent(`/i/${code}`)}`}>
                sign in
              </Link>{" "}
              and open this link again: you keep one account for every team. Forgot your password? A coach on your other team can set a new one.
            </p>
            <label className="flex items-center gap-2">
              <input type="checkbox" name="differentPlayer" value="1" /> I&apos;m a different player (a brother or sister)
            </label>
          </div>
        )}
        {error}
        <button className="btn btn-accent text-base">Make my account</button>
      </form>
      <p className="text-sm text-muted">
        Already have an account from another team?{" "}
        <Link className="font-semibold text-ink underline" href={`/sign-in?next=${encodeURIComponent(`/i/${code}`)}`}>
          Sign in
        </Link>{" "}
        and open this link again.
      </p>
      <p className="mt-auto pt-6 text-xs text-muted">
        RepWon saves your name, username, position and answers so your coach can see how you&apos;re doing.{" "}
        <a className="underline" href="/privacy">
          Privacy
        </a>
      </p>
    </main>
  );
}
