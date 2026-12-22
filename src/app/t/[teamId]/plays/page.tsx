import Link from "next/link";
import { and, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { plays } from "@/db/schema";
import { MenuButton } from "@/components/menu-button";
import { playbookFormations } from "@/server/formations";
import { requireCoach } from "@/server/teams";
import { OldPlays } from "./old-plays";
import { PagesView } from "./pages-view";
import { PlaysView } from "./plays-view";

export const metadata = { title: "Playbook" };

const tab = (on: boolean) => `px-3 py-1.5 text-sm font-semibold ${on ? "bg-brand text-brand-ink" : "bg-card hover:text-brand"}`;

/**
 * The playbook: every play, findable by anything it is (the Plays view), or
 * the coach's own pages with every drawing Reps found on them (Pages).
 */
export default async function Playbook({ params, searchParams }: PageProps<"/t/[teamId]/plays">) {
  const { teamId } = await params;
  const sp = await searchParams;
  await requireCoach(teamId);
  if (sp.view === "old") return <OldPlays teamId={teamId} sp={sp} />;

  const [c] = await db
    .select({ n: sql<number>`count(*) filter (where jsonb_array_length(coalesce(${plays.data}->'players', '[]'::jsonb)) > 0)::int` })
    .from(plays)
    .where(and(eq(plays.teamId, teamId), eq(plays.archived, false), eq(plays.kind, "play")));
  // formation drawings aren't plays: say where they are
  const waiting = (await playbookFormations(teamId)).length;
  const pages = sp.view === "pages" || !c?.n;

  const t = `/t/${teamId}`;
  const header = (
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div className="flex flex-wrap items-baseline gap-x-4 gap-y-2">
        <h1 className="text-5xl leading-none">Playbook</h1>
        {(c?.n ?? 0) > 0 && (
          <div className="flex overflow-hidden rounded-lg border border-line" role="group" aria-label="Show">
            <Link href={`${t}/plays`} className={tab(!pages)} aria-pressed={!pages}>
              Plays
            </Link>
            <Link href={`${t}/plays?view=pages`} className={tab(pages)} aria-pressed={pages}>
              Your pages
            </Link>
          </div>
        )}
      </div>
      <div className="flex flex-wrap gap-2">
        <MenuButton
          label="Playbook tools"
          items={[
            { href: `${t}/plays/formations`, label: "Formations", note: "Your formations, drawn once" },
            { href: `${t}/plays/blocking`, label: "Blocking schemes", note: "Runs blocked by rule, against any front" },
            { href: `${t}/plays/naming`, label: "Naming rules", note: "How your calls are built" },
          ]}
        />
        <MenuButton
          label="+ New"
          primary
          items={[
            { href: `${t}/plays/build`, label: "Draw a play", note: "Formation, motion, routes and blocks" },
            { href: `${t}/plays/build?side=defense`, label: "Draw a defensive call", note: "Front, coverage, zones and blitzes" },
            { href: `${t}/uploads`, label: "Upload playbook pages", note: "A PDF: Reps splits it into plays" },
          ]}
        />
      </div>
    </div>
  );

  const note = waiting > 0 && (
    <p className="text-sm text-muted">
      {waiting} formation drawing{waiting === 1 ? "" : "s"} from your playbook {waiting === 1 ? "is" : "are"} kept out of your plays.{" "}
      <Link href={`${t}/plays/formations`} className="font-semibold text-ink underline">
        See {waiting === 1 ? "it" : "them"} on Formations
      </Link>
    </p>
  );
  const top = (
    <>
      {header}
      {note}
    </>
  );

  return pages ? <PagesView teamId={teamId} sp={sp} header={top} /> : <PlaysView teamId={teamId} sp={sp} header={top} />;
}
