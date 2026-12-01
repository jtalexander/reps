import Link from "next/link";
import { requireProduct } from "@/shared/access/server";

export const metadata = { title: "Film" };

/** Film in Breakdown. Automatic breakdown is being built; marking a snap by hand works today. */
export default async function Film({ params }: PageProps<"/t/[teamId]/film">) {
  const { teamId } = await params;
  const access = await requireProduct(teamId, "breakdown");
  return (
    <div className="flex flex-col gap-5">
      <div>
        <h1 className="text-4xl">Film</h1>
        <p className="max-w-prose text-sm text-muted">Automatic breakdown of game film is being built. Today you can mark a snap by hand: choose a game video from your computer, stop it before the snap and mark the players. It reads the formation and opens the play builder with their lineup, ready for the scout playbook.</p>
        <p className="mt-1 max-w-prose text-sm text-muted">Film isn&rsquo;t stored in RepWon yet: the video plays from your computer and is never uploaded.</p>
      </div>
      {access.can("film.breakdown") ? (
        <Link href={`/t/${teamId}/film/mark`} className="btn btn-primary min-h-11 self-start px-4">
          Choose a video and mark a snap
        </Link>
      ) : (
        <p className="card p-4 text-sm text-muted">Your role on this team can watch but not break down film. Ask your head coach.</p>
      )}
    </div>
  );
}
