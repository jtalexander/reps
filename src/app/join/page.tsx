import Link from "next/link";
import { getSessionUser } from "@/server/teams";
import { spotsForUser } from "@/shared/accounts/server";
import { chooseSpotAction, signOutAction } from "./actions";

export const metadata = { title: "Join your team" };

/** For players: their teams, or how to join one (the coach sends each player their own link). */
export default async function Join() {
  const user = await getSessionUser();
  const spots = user ? await spotsForUser(user.id) : [];
  return (
    <main className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center gap-6 px-4 py-12">
      <h1 className="text-4xl">Join your team</h1>
      {spots.length > 0 && (
        <section className="flex flex-col gap-2">
          <h2 className="label">Your teams</h2>
          {spots.map((s) => (
            <form key={s.player.id} action={chooseSpotAction.bind(null, s.player.id)}>
              <button className="card flex w-full items-center justify-between p-3 text-left hover:border-ink">
                <span className="font-semibold">{s.team.name}</span>
                <span className="text-sm text-muted">{s.player.name}</span>
              </button>
            </form>
          ))}
        </section>
      )}
      <p className={spots.length > 0 ? "text-sm text-muted" : ""}>
        {spots.length > 0 ? "To join another team, open the link that team's coach sent you." : "Your coach sends you your own link. Open it to make your account: it's just for you and works once."}
      </p>
      {user ? (
        <form action={signOutAction} className="text-center text-sm text-muted">
          Signed in as {user.name}. <button className="font-semibold text-ink underline">Sign out</button>
        </form>
      ) : (
        <p className="text-center text-sm text-muted">
          Already made your account?{" "}
          <Link className="font-semibold text-ink underline" href="/sign-in?next=/study">
            Sign in
          </Link>
        </p>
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
