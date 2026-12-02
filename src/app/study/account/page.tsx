import Link from "next/link";
import { requirePlayer } from "@/server/player-session";
import { leaveAction } from "../actions";
import { PasswordForm } from "./password-form";

export const metadata = { title: "My account" };

/** A player's own account: change the password (after a coach set a new one, say), and sign out, which a phone otherwise has no button for. */
export default async function Account() {
  const me = await requirePlayer();
  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col gap-5 px-4 py-6 lg:max-w-3xl lg:px-8">
      <header>
        <h1 className="text-4xl">My account</h1>
        <p className="text-sm text-muted">
          {me.player.name}
          {me.player.jersey ? ` #${me.player.jersey}` : ""} · {me.team.name}
        </p>
      </header>
      <section className="card flex flex-col gap-3 p-4">
        <h2 className="text-2xl">Change password</h2>
        <PasswordForm />
      </section>
      <section className="flex flex-wrap items-center gap-4 text-sm">
        <form action={leaveAction}>
          <button className="btn btn-outline">Sign out</button>
        </form>
        <Link href="/privacy" className="text-muted underline">
          Privacy
        </Link>
      </section>
    </main>
  );
}
