import Link from "next/link";
import { redirect } from "next/navigation";
import { currentPlayer } from "@/server/player-session";

export default async function Home() {
  if (await currentPlayer()) redirect("/study");
  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center gap-8 px-4 py-12">
      <div>
        <p className="eyebrow">
          <span className="h-px w-8 bg-brand" />
          Playbook study for every position
        </p>
        <h1 className="mt-4 text-8xl leading-[0.85]">
          <span className="gold-text">Reps</span>
        </h1>
        <p className="mt-4 text-muted">Your playbook, turned into study and quizzes for every position.</p>
      </div>
      <div className="flex flex-col gap-3">
        <Link href="/join" className="btn btn-accent">
          I&apos;m a player — join my team
        </Link>
        <Link href="/coach" className="btn btn-outline">
          Coach sign in
        </Link>
      </div>
      <ul className="flex flex-col gap-1 border-t border-line pt-4 text-sm text-muted" aria-label="RepWon products">
        <li>
          <b className="text-ink">RepWon Install</b> · the playbook, taught and quizzed
        </li>
        <li>
          <b className="text-ink">RepWon Breakdown</b> · opponents, scout cards, schedule and film
        </li>
        <li>
          RepWon Prospect <span className="rounded bg-card-2 px-1.5 py-0.5 text-xs">Coming soon</span>
        </li>
        <li>
          RepWon Youth <span className="rounded bg-card-2 px-1.5 py-0.5 text-xs">Coming soon</span>
        </li>
      </ul>
    </main>
  );
}
