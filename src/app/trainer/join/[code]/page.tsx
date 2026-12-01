import Link from "next/link";
import { getSessionUser } from "@/shared/teams";
import { CATEGORY_LABEL } from "@/prospect/metrics";
import { grantByInvite } from "@/prospect/server/trainers";
import { acceptGrantAction } from "../../actions";

export const metadata = { title: "Trainer invite", robots: { index: false, follow: false } };

/** A trainer's invite: it says what they're being given before they accept with their own account. */
export default async function TrainerJoin({ params }: PageProps<"/trainer/join/[code]">) {
  const { code } = await params;
  const found = await grantByInvite(code);
  const user = await getSessionUser();
  if (!found)
    return (
      <main className="mx-auto flex w-full max-w-md flex-1 flex-col gap-3 px-4 py-10">
        <h1 className="text-4xl">That link doesn&rsquo;t work</h1>
        <p className="text-sm text-muted">It may have been used already, or the coach ended it. Ask the coach for a new one.</p>
        {user && user.kind !== "player" && (
          <Link href="/trainer" className="btn btn-primary self-start">
            Players you train
          </Link>
        )}
      </main>
    );
  const { grant, playerName, teamName } = found;
  const next = encodeURIComponent(`/trainer/join/${code}`);
  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col gap-4 px-4 py-10 text-sm">
      <div>
        <p className="eyebrow">{teamName}</p>
        <h1 className="mt-1 text-4xl">Train {playerName}</h1>
      </div>
      <p>
        The coaching staff invited <b>{grant.trainerName}</b>
        {grant.organization ? ` (${grant.organization})` : ""} to help develop {playerName}.
      </p>
      <ul className="card list-inside list-disc p-4">
        <li>See {grant.scopes.map((s) => CATEGORY_LABEL[s].toLowerCase()).join(" and ")} plans, workouts and numbers</li>
        {grant.canLog && <li>Log workouts and results</li>}
        {grant.canVerify && <li>Verify numbers you measure yourself, under your name</li>}
        {grant.expiresOn && <li>Until {grant.expiresOn}</li>}
      </ul>
      <p className="text-muted">You won&rsquo;t see grades, the playbook, messages, contact details or any other player. The staff can end this at any time.</p>
      {!user ? (
        <div className="flex flex-col gap-2">
          <Link href={`/sign-up?next=${next}`} className="btn btn-primary">
            Create your account
          </Link>
          <Link href={`/sign-in?next=${next}`} className="btn btn-ghost">
            I already have an account
          </Link>
        </div>
      ) : user.kind === "player" ? (
        <p className="rounded-lg bg-bad-bg px-3 py-2 text-bad">You&rsquo;re signed in as a player. Trainers need their own account.</p>
      ) : (
        <form action={acceptGrantAction.bind(null, code)} className="flex flex-col gap-2">
          <button className="btn btn-primary">Accept as {user.name}</button>
          <p className="text-muted">The link works once, for this account.</p>
        </form>
      )}
    </main>
  );
}
