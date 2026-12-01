import Link from "next/link";
import { requireUser } from "@/shared/teams";
import { CATEGORY_LABEL } from "@/prospect/metrics";
import { grantsForTrainer } from "@/prospect/server/trainers";

export const metadata = { title: "Players you train" };

/** A trainer's home: only the players a coaching staff gave them. */
export default async function TrainerHome() {
  const user = await requireUser("/trainer");
  const grants = await grantsForTrainer(user.id);
  return (
    <main className="mx-auto flex w-full max-w-xl flex-1 flex-col gap-5 px-4 py-8">
      <div>
        <p className="eyebrow">RepWon Prospect</p>
        <h1 className="mt-1 text-4xl">Players you train</h1>
        <p className="mt-1 text-sm text-muted">Signed in as {user.name}. You see the strength or speed data each coaching staff shared with you, and nothing else.</p>
      </div>
      {grants.length === 0 ? (
        <p className="card p-4 text-sm text-muted">No players yet. A coach sends you an invite link for each player; open it while signed in to this account.</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {grants.map(({ grant, playerName, teamName, positions }) => (
            <li key={grant.id}>
              <Link href={`/trainer/${grant.id}`} className="card flex flex-wrap items-center justify-between gap-2 p-4 hover:border-ink">
                <span>
                  <b>{playerName}</b>
                  <span className="block text-sm text-muted">{[teamName, positions.join(" / ")].filter(Boolean).join(" · ")}</span>
                </span>
                <span className="text-sm text-muted">{grant.scopes.map((s) => CATEGORY_LABEL[s]).join(" and ")}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
