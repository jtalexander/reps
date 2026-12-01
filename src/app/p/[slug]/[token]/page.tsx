import Link from "next/link";
import { notFound } from "next/navigation";
import { CATEGORIES, CATEGORY_LABEL } from "@/prospect/metrics";
import { MIN_GRADED } from "@/prospect/publish";
import { publicProfileByToken, settingsBySlug } from "@/prospect/server/public";
import { MeasurableCard } from "@/prospect/ui/progress";

export async function generateMetadata({ params }: PageProps<"/p/[slug]/[token]">) {
  const { slug, token } = await params;
  const settings = await settingsBySlug(slug);
  const profile = settings ? await publicProfileByToken(settings, token) : null;
  return { title: profile ? `${profile.name} · ${profile.school}` : "Player" };
}

/**
 * One player's profile as a recruiter sees it. Everything on this page comes
 * from publicProfile(): if a group isn't switched on, it isn't in the data.
 */
export default async function PublicPlayer({ params }: PageProps<"/p/[slug]/[token]">) {
  const { slug, token } = await params;
  const settings = await settingsBySlug(slug);
  const profile = settings ? await publicProfileByToken(settings, token) : null;
  if (!profile) notFound();
  const facts = [
    ["Position", profile.positions.join(" / ")],
    ["Class", profile.gradYear ? String(profile.gradYear) : ""],
    ["Height", profile.height],
    ["Weight", profile.weightLb ? `${profile.weightLb} lb` : ""],
  ].filter(([, v]) => v);
  return (
    <article className="flex flex-col gap-8">
      <div>
        <Link href={`/p/${slug}`} className="text-sm text-muted underline">
          All players
        </Link>
        <div className="mt-2 flex items-center gap-4">
          {profile.jersey && (
            <span className="flex size-16 shrink-0 items-center justify-center font-display text-3xl font-black" style={{ background: "var(--school)", color: "var(--school-ink)" }} aria-label={`Number ${profile.jersey}`}>
              {profile.jersey}
            </span>
          )}
          <h1 className="text-4xl sm:text-5xl">{profile.name}</h1>
        </div>
        {facts.length > 0 && (
          <dl className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
            {facts.map(([k, v]) => (
              <div key={k} className="card p-3">
                <dt className="font-label text-xs tracking-widest text-muted uppercase">{k}</dt>
                <dd className="text-xl font-bold">{v}</dd>
              </div>
            ))}
          </dl>
        )}
        {profile.bio && <p className="mt-4 max-w-prose whitespace-pre-line">{profile.bio}</p>}
      </div>

      {profile.measurables && profile.measurables.length > 0 && (
        <section className="flex flex-col gap-3">
          <div>
            <h2 className="text-2xl">Strength and speed</h2>
            <p className="text-sm text-muted">
              <span className="font-semibold text-ok">✓ Verified</span> numbers were measured by an outside trainer, named beside each one. Everything else is reported by the player or the coaching staff and says so. Solid dots on a chart are verified numbers.
            </p>
          </div>
          {CATEGORIES.map((c) => {
            const list = profile.measurables!.filter((m) => m.category === c);
            if (list.length === 0) return null;
            return (
              <div key={c} className="flex flex-col gap-2">
                <h3 className="font-label text-sm tracking-widest text-muted uppercase">{CATEGORY_LABEL[c]}</h3>
                <div className="grid gap-3 sm:grid-cols-2">
                  {list.map((m) => (
                    <MeasurableCard key={m.label} label={m.label} unit={m.unit} better={m.better} pr={m.progress} />
                  ))}
                </div>
              </div>
            );
          })}
        </section>
      )}

      {profile.grades && (profile.grades.playbook || profile.grades.concepts) && (
        <section className="flex flex-col gap-3">
          <div>
            <h2 className="text-2xl">Football knowledge</h2>
            <p className="text-sm text-muted">Grades from quizzes the player takes in RepWon Install. A grade appears once at least {MIN_GRADED} questions are answered.</p>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            {(
              [
                ["Team playbook", "How well the player knows this program's own plays, assignments and rules.", profile.grades.playbook],
                ["Football concepts", "Standard football concepts every program teaches: the same questions at every school.", profile.grades.concepts],
              ] as const
            ).map(([title, help, g]) =>
              g ? (
                <div key={title} className="card p-4">
                  <h3 className="text-lg">{title}</h3>
                  <p className="text-4xl font-bold tabular-nums">{g.percent}%</p>
                  <p className="text-sm text-muted">{g.answered} questions answered</p>
                  <p className="mt-1 text-sm text-muted">{help}</p>
                </div>
              ) : null,
            )}
          </div>
        </section>
      )}

      {profile.highlights && profile.highlights.length > 0 && (
        <section className="flex flex-col gap-3">
          <h2 className="text-2xl">Highlights</h2>
          <ul className="flex flex-col gap-2">
            {profile.highlights.map((h) => (
              <li key={h.url}>
                <a href={h.url} target="_blank" rel="noopener noreferrer nofollow" className="card flex items-center justify-between gap-3 p-4 hover:border-brand">
                  <span className="font-semibold">{h.title}</span>
                  <span className="shrink-0 text-sm text-muted">Watch on Hudl ↗</span>
                </a>
              </li>
            ))}
          </ul>
        </section>
      )}
    </article>
  );
}
