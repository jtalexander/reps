import Link from "next/link";
import { and, asc, eq } from "drizzle-orm";
import { notFound } from "next/navigation";
import { db } from "@/db";
import { players, teams } from "@/db/schema";
import { getSessionUser, normalizeJoinCode } from "@/server/teams";
import { chooseSpotAction, claimSpotAction, signOutAction } from "../actions";

export const metadata = { title: "Who are you?" };

/**
 * The team's roster, for a player with the join code. A name nobody has
 * claimed leads to making an account; a claimed name is that player's alone.
 */
export default async function Pick({ params, searchParams }: PageProps<"/join/[code]">) {
  const { code } = await params;
  const { e } = await searchParams;
  const [team] = await db.select().from(teams).where(eq(teams.joinCode, normalizeJoinCode(code)));
  if (!team) notFound();
  const roster = await db
    .select({ id: players.id, name: players.name, jersey: players.jersey, userId: players.userId })
    .from(players)
    .where(and(eq(players.teamId, team.id), eq(players.active, true)))
    .orderBy(asc(players.name));
  const user = await getSessionUser();
  const mine = user ? roster.find((p) => p.userId === user.id) : undefined;
  const isPlayer = user?.kind === "player";
  const signInHref = `/sign-in?next=${encodeURIComponent(`/join/${code}`)}`;
  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col px-4 py-8">
      <Link href="/join" className="text-sm text-muted underline">
        Different code
      </Link>
      <h1 className="mt-2 text-4xl">{team.name}</h1>
      {mine ? (
        <form action={chooseSpotAction.bind(null, mine.id)} className="card mt-4 flex flex-col gap-3 p-4">
          <p>
            You&apos;re on this team as <b>{mine.name}</b>.
          </p>
          <button className="btn btn-accent self-start">Start studying</button>
        </form>
      ) : user && !isPlayer ? (
        <form action={signOutAction} className="card mt-4 flex flex-col gap-3 p-4 text-sm">
          <p>You&apos;re signed in as a coach ({user.name}). Players join with their own account.</p>
          <button className="btn btn-outline self-start">Sign out</button>
        </form>
      ) : (
        <>
          <p className="mb-4 text-muted">{isPlayer ? "Tap your name to join this team with your account." : "Tap your name to make your account."}</p>
          {e === "taken" && <p className="mb-3 rounded-lg bg-bad-bg px-3 py-2 text-sm text-bad">Someone already has that name. If it&apos;s yours, tell your coach.</p>}
          {roster.length === 0 && <p className="card p-4 text-sm text-muted">Your coach hasn&apos;t added players yet.</p>}
          <ul className="flex flex-col gap-2">
            {roster.map((p) => {
              const label = (
                <>
                  <span className="font-semibold">
                    {p.name} {p.jersey && <span className="text-muted">#{p.jersey}</span>}
                  </span>
                  {p.userId && <span className="text-xs text-muted">Has an account</span>}
                </>
              );
              const row = "card flex w-full items-center justify-between gap-3 p-3 text-left";
              if (p.userId)
                return (
                  <li key={p.id} className={`${row} opacity-60`}>
                    {label}
                  </li>
                );
              return (
                <li key={p.id}>
                  {isPlayer ? (
                    <form action={claimSpotAction.bind(null, code, p.id)}>
                      <button className={`${row} hover:border-ink`}>{label}</button>
                    </form>
                  ) : (
                    <Link href={`/join/${code}/${p.id}`} className={`${row} hover:border-ink`}>
                      {label}
                    </Link>
                  )}
                </li>
              );
            })}
          </ul>
          {!user && (
            <p className="mt-4 text-sm text-muted">
              Already made your account?{" "}
              <Link className="font-semibold text-ink underline" href={signInHref}>
                Sign in
              </Link>
              . Is your name taken and it wasn&apos;t you? Tell your coach.
            </p>
          )}
        </>
      )}
      <p className="mt-auto pt-6 text-xs text-muted">
        RepWon saves your name, position and answers so your coach can see how you&apos;re doing.{" "}
        <a className="underline" href="/privacy">
          Privacy
        </a>
      </p>
    </main>
  );
}
