import Link from "next/link";
import { listGames, listOpponents } from "@/breakdown/scout/service";
import { getAccess } from "@/shared/access/server";

export const metadata = { title: "Breakdown" };

const day = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" });

/** Breakdown's front page: the next game, the opponents, and where to start. */
export default async function BreakdownHome({ params }: PageProps<"/t/[teamId]/breakdown">) {
  const { teamId } = await params;
  const access = await getAccess(teamId);
  if (!access.products.breakdown) {
    return (
      <div className="card flex flex-col gap-2 p-6">
        <h1 className="text-3xl">RepWon Breakdown isn&rsquo;t on your school&rsquo;s plan</h1>
        <p className="max-w-prose text-sm text-muted">Breakdown is where opponent playbooks, the schedule and film live. To add it, contact RepWon.</p>
      </div>
    );
  }
  const [games, opponents] = await Promise.all([listGames(teamId), listOpponents(teamId)]);
  const today = new Date().toISOString().slice(0, 10);
  const next = games.find((g) => g.game.gameDate >= today);
  const plays = opponents.reduce((n, o) => n + o.plays, 0);
  const base = `/t/${teamId}`;
  return (
    <div className="flex flex-col gap-5">
      <h1 className="text-4xl">Breakdown</h1>
      <section className="card flex flex-col gap-2 border-brand p-4">
        <p className="eyebrow">Next game</p>
        {next ? (
          <>
            <h2 className="text-2xl">
              {next.game.homeAway === "away" ? "at" : "vs"} {next.opponent.name}
            </h2>
            <p className="text-sm text-muted">
              {day(next.game.gameDate)}
              {next.game.kickoff ? ` · ${next.game.kickoff}` : ""}
            </p>
            <Link href={`${base}/scout/${next.opponent.id}`} className="btn btn-primary min-h-11 self-start px-4">
              Open their scout playbook
            </Link>
          </>
        ) : (
          <>
            <p className="text-sm text-muted">No game ahead on the schedule.</p>
            <Link href={`${base}/schedule`} className="btn btn-primary min-h-11 self-start px-4">
              Add a game
            </Link>
          </>
        )}
      </section>
      <div className="grid gap-3 sm:grid-cols-3">
        <Link href={`${base}/scout`} className="card flex flex-col gap-1 p-4 hover:border-brand">
          <span className="text-xl">Scout</span>
          <span className="text-sm text-muted">
            {opponents.length} opponent{opponents.length === 1 ? "" : "s"}, {plays} scout play{plays === 1 ? "" : "s"}
          </span>
        </Link>
        <Link href={`${base}/schedule`} className="card flex flex-col gap-1 p-4 hover:border-brand">
          <span className="text-xl">Schedule</span>
          <span className="text-sm text-muted">
            {games.length} game{games.length === 1 ? "" : "s"}
          </span>
        </Link>
        <Link href={`${base}/film`} className="card flex flex-col gap-1 p-4 hover:border-brand">
          <span className="text-xl">Film</span>
          <span className="text-sm text-muted">Mark a snap and turn it into a scout play</span>
        </Link>
      </div>
    </div>
  );
}
