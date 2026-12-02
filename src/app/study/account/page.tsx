import Link from "next/link";
import { requirePlayer } from "@/server/player-session";
import { gradeLabel, gradeOf } from "@/shared/roster/rules";
import { leaveAction, setClassYearAction } from "../actions";
import { PasswordForm } from "./password-form";

export const metadata = { title: "My account" };

/** A player's own account: change the password (after a coach set a new one, say), their graduation year (a reclass), and sign out, which a phone otherwise has no button for. */
export default async function Account({ searchParams }: PageProps<"/study/account">) {
  const me = await requirePlayer();
  const { year } = await searchParams;
  const g = gradeOf(me.player.classYear, new Date());
  const grade = g !== null && g >= 1 && g <= 12 ? gradeLabel(g) : "";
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
      <section className="card flex flex-col gap-3 p-4">
        <h2 className="text-2xl">Graduation year</h2>
        <p className="text-sm text-muted">
          {me.player.classYear ? `Class of ${me.player.classYear}${grade ? ` (${grade} grade now)` : ""}.` : "Not set yet."} If you reclassed, change it here: it changes on every team you&apos;re on now. Teams you&apos;ve left keep what they had. Your coach can change it too.
        </p>
        <form action={setClassYearAction} className="flex flex-wrap items-end gap-2">
          <div className="w-32">
            <label className="label" htmlFor="classYear">
              Class of
            </label>
            <input id="classYear" name="classYear" className="input" inputMode="numeric" defaultValue={me.player.classYear ?? ""} placeholder="2030" required />
          </div>
          <button className="btn btn-primary">Save</button>
        </form>
        {year === "saved" && <p role="status" className="text-sm text-ok">Saved.</p>}
        {year === "bad" && (
          <p role="alert" className="text-sm text-bad">
            Type the year you&apos;ll graduate, like 2030, or your grade, like 10.
          </p>
        )}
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
