import type { CSSProperties, ReactNode } from "react";
import { notFound } from "next/navigation";
import { settingsBySlug } from "@/prospect/server/public";
import { themeVars } from "@/prospect/theme";

/** Player pages are reached through the program's own link, never by searching a minor's name. */
export const metadata = { robots: { index: false, follow: false } };

/**
 * A team's public pages, in the school's colors instead of RepWon's. A team
 * whose page is off answers exactly like a team that doesn't exist.
 */
export default async function PublicLayout({ children, params }: { children: ReactNode; params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const settings = await settingsBySlug(slug);
  if (!settings) notFound();
  return (
    <div style={themeVars(settings.colorPrimary, settings.colorSecondary) as CSSProperties} className="flex flex-1 flex-col bg-bg text-ink">
      <header style={{ background: "var(--school)", color: "var(--school-ink)", borderBottom: "6px solid var(--school-2)" }}>
        <div className="mx-auto flex max-w-4xl flex-col px-4 py-6">
          <span className="font-label text-xs font-bold tracking-widest uppercase opacity-80">Player profiles</span>
          <span className="font-display text-3xl leading-tight font-black tracking-wide uppercase sm:text-4xl">{settings.schoolName}</span>
        </div>
      </header>
      <main className="mx-auto w-full max-w-4xl flex-1 px-4 py-6">{children}</main>
      <footer className="mx-auto w-full max-w-4xl px-4 py-6 text-xs text-muted">
        Published by the {settings.schoolName} coaching staff with each family&rsquo;s consent. To reach a player, contact the coaching staff. Profiles by RepWon.
      </footer>
    </div>
  );
}
