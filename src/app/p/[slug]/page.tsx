import Link from "next/link";
import { notFound } from "next/navigation";
import { publicCards, settingsBySlug } from "@/prospect/server/public";

export async function generateMetadata({ params }: PageProps<"/p/[slug]">) {
  const settings = await settingsBySlug((await params).slug);
  return { title: settings ? `${settings.schoolName} players` : "Players" };
}

/** The team's players page: one card per published profile. */
export default async function PublicPlayers({ params }: PageProps<"/p/[slug]">) {
  const { slug } = await params;
  const settings = await settingsBySlug(slug);
  if (!settings) notFound();
  const cards = await publicCards(settings);
  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-3xl">Players</h1>
      {cards.length === 0 ? (
        <p className="card p-4 text-sm text-muted">No player profiles are published yet.</p>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2">
          {cards.map((c) => (
            <li key={c.token}>
              <Link href={`/p/${slug}/${c.token}`} className="card flex h-full items-center gap-4 p-4 hover:border-brand">
                <span className="flex size-14 shrink-0 items-center justify-center font-display text-2xl font-black" style={{ background: "var(--school)", color: "var(--school-ink)" }} aria-hidden>
                  {c.jersey ?? c.positions[0] ?? "•"}
                </span>
                <span className="min-w-0">
                  <span className="block truncate text-lg font-bold">{c.name}</span>
                  <span className="block text-sm text-muted">{[c.positions.join(" / "), c.gradYear ? `Class of ${c.gradYear}` : ""].filter(Boolean).join(" · ")}</span>
                  <span className="block text-sm text-muted">{[c.height, c.weightLb ? `${c.weightLb} lb` : ""].filter(Boolean).join(" · ")}</span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
