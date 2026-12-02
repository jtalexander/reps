import Link from "next/link";
import { and, eq } from "drizzle-orm";
import { notFound, redirect } from "next/navigation";
import { db } from "@/db";
import { players, teams } from "@/db/schema";
import { getSessionUser, normalizeJoinCode } from "@/server/teams";
import { PASSWORD_MIN, USERNAME_MAX, USERNAME_MIN } from "@/shared/accounts/rules";
import { createAccountAction } from "../../actions";

export const metadata = { title: "Make your account" };

/** A player makes their account for the roster name they tapped. */
export default async function MakeAccount({ params, searchParams }: PageProps<"/join/[code]/[playerId]">) {
  const { code, playerId } = await params;
  const { e, u, g } = await searchParams;
  if (!/^[0-9a-f-]{36}$/i.test(playerId)) notFound();
  const [team] = await db.select().from(teams).where(eq(teams.joinCode, normalizeJoinCode(code)));
  if (!team) notFound();
  const [player] = await db
    .select({ id: players.id, name: players.name, userId: players.userId })
    .from(players)
    .where(and(eq(players.teamId, team.id), eq(players.id, playerId), eq(players.active, true)));
  if (!player) notFound();
  if (player.userId || (await getSessionUser())) redirect(`/join/${code}`);
  const text = (v: unknown) => (typeof v === "string" ? v : "");
  return (
    <main className="mx-auto flex w-full max-w-sm flex-1 flex-col gap-5 px-4 py-8">
      <Link href={`/join/${code}`} className="text-sm text-muted underline">
        Not {player.name}?
      </Link>
      <div>
        <p className="eyebrow">{team.name}</p>
        <h1 className="mt-1 text-4xl">{player.name}, make your account</h1>
        <p className="mt-2 text-sm text-muted">You&apos;ll sign in with this every time. Nobody else can use your name once it&apos;s yours.</p>
      </div>
      <form action={createAccountAction.bind(null, code, player.id)} className="flex flex-col gap-4">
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
        <div>
          <label className="label" htmlFor="guardianEmail">
            A parent or guardian&apos;s email
          </label>
          <input id="guardianEmail" name="guardianEmail" type="email" className="input" defaultValue={text(g)} autoComplete="off" required />
          <p className="mt-1 text-xs text-muted">Not yours. We tell them you joined, and it&apos;s where a password reset goes if you forget yours.</p>
        </div>
        {typeof e === "string" && e && <p className="rounded-lg bg-bad-bg px-3 py-2 text-sm text-bad">{e}</p>}
        <button className="btn btn-accent text-base">Make my account</button>
      </form>
      <p className="mt-auto pt-6 text-xs text-muted">
        RepWon saves your name, username, position and answers so your coach can see how you&apos;re doing.{" "}
        <a className="underline" href="/privacy">
          Privacy
        </a>
      </p>
    </main>
  );
}
