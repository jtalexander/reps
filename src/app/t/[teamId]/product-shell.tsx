"use client";
/**
 * The frame around every coach page. Install, Breakdown and Prospect look
 * like separate apps: each has its own name and menu, with a switch between them.
 * Which one you are in comes from the page's address.
 */
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

export type ProductKey = "install" | "breakdown" | "prospect";

const TABS: Record<ProductKey, ReadonlyArray<readonly [string, string]>> = {
  install: [
    ["", "Home"],
    ["/teach", "Teach"],
    ["/install", "Install"],
    ["/gameplan", "Game plan"],
    ["/plays", "Playbook"],
    ["/basics", "Basics"],
    ["/uploads", "Upload"],
    ["/media", "Media"],
    ["/sets", "Study sets"],
    ["/results", "Results"],
    ["/messages", "Messages"],
  ],
  breakdown: [
    ["/breakdown", "Home"],
    ["/scout", "Scout"],
    ["/schedule", "Schedule"],
    ["/film", "Film"],
  ],
  prospect: [
    ["/prospect", "Players"],
    ["/prospect/camps", "Camps"],
    ["/prospect/settings", "Public page"],
  ],
};
/** In both apps. */
const SHARED = [
  ["/roster", "Roster"],
  ["/settings", "Settings"],
] as const;

const BREAKDOWN_PATHS = ["/breakdown", "/scout", "/schedule", "/film"];
const SHARED_PATHS = SHARED.map(([href]) => href);
const PROSPECT_PATHS = ["/prospect"];
const NAME: Record<ProductKey, string> = { install: "Install", breakdown: "Breakdown", prospect: "Prospect" };
const HOME: Record<ProductKey, string> = { install: "", breakdown: "/breakdown", prospect: "/prospect" };

export interface ShellProps {
  teamId: string;
  teamName: string;
  /** which apps the school has */
  products: Record<ProductKey, boolean>;
  /** whether this coach may print in each app */
  print: Record<ProductKey, boolean>;
  children: ReactNode;
}

export function ProductShell({ teamId, teamName, products, print, children }: ShellProps) {
  const path = usePathname();
  const base = `/t/${teamId}`;
  const rest = path.startsWith(base) ? path.slice(base.length) : "";
  const under = (hrefs: readonly string[]) => hrefs.some((h) => rest === h || rest.startsWith(`${h}/`));
  const shared = under(SHARED_PATHS);
  // a shared page (Roster, Settings) stays in the app you came from; the address can't say which, so it shows the first app the school has
  const product: ProductKey = under(PROSPECT_PATHS) ? "prospect" : under(BREAKDOWN_PATHS) ? "breakdown" : shared && !products.install && products.breakdown ? "breakdown" : "install";
  const locked = !products[product] && !shared && rest !== "/breakdown";
  const owned = (["install", "breakdown", "prospect"] as const).filter((p) => products[p]).map((p) => NAME[p]);
  const tabs = [...TABS[product], ...SHARED];

  return (
    <div className="flex flex-1 flex-col" data-product={product}>
      <header className="sticky top-0 z-20 border-b border-line bg-bg/95 backdrop-blur print:hidden">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 pt-3 pb-2">
          <Link href={base + HOME[product]} className="flex min-w-0 flex-col leading-none">
            <span className="truncate font-display text-xl font-black tracking-wide uppercase">{teamName}</span>
            <span className="font-display text-sm font-black tracking-wide text-brand uppercase">RepWon {NAME[product]}</span>
          </Link>
          <div className="flex items-center gap-3">
            <nav aria-label="RepWon apps" className="flex overflow-hidden rounded border border-line font-label text-xs font-bold tracking-widest uppercase">
              {(["install", "breakdown", "prospect"] as const).map((p) => (
                <Link key={p} href={base + HOME[p]} aria-current={p === product ? "page" : undefined} className={`px-3 py-1.5 ${p === product ? "bg-brand text-brand-ink" : "text-muted hover:text-ink"}`}>
                  {NAME[p]}
                  {!products[p] && <span className="sr-only"> (not on your plan)</span>}
                  {!products[p] && <span aria-hidden> 🔒</span>}
                </Link>
              ))}
            </nav>
            <Link href="/coach" className="shrink-0 font-label text-xs font-bold tracking-widest text-muted uppercase hover:text-brand">
              Teams
            </Link>
          </div>
        </div>
        <nav aria-label={`${NAME[product]} pages`} className="mx-auto flex max-w-5xl gap-1 overflow-x-auto px-2 font-label text-xs font-bold tracking-widest uppercase">
          {tabs.map(([href, label]) => {
            const full = base + href;
            // an app's first tab is its home: it stays lit only on pages that aren't another tab's
            const deeper = tabs.some(([other]) => other !== href && other.startsWith(`${href}/`) && (path === base + other || path.startsWith(`${base}${other}/`)));
            const active = href === "" ? path === base : (path === full || path.startsWith(`${full}/`)) && !deeper;
            return (
              <Link key={href} href={full} className={`shrink-0 border-b-2 px-3 py-2.5 ${active ? "border-brand text-brand" : "border-transparent text-muted hover:text-ink"}`}>
                {label}
              </Link>
            );
          })}
        </nav>
      </header>
      <main className={`mx-auto w-full max-w-5xl flex-1 px-4 py-6 ${print[product] ? "" : "no-print"}`}>
        {locked ? (
          <div className="card flex flex-col gap-2 p-6">
            <h1 className="text-3xl">RepWon {NAME[product]} isn&rsquo;t on your school&rsquo;s plan</h1>
            <p className="max-w-prose text-sm text-muted">
              {owned.length ? `Your school has RepWon ${owned.join(" and ")}. ` : ""}To add {NAME[product]}, contact RepWon.
            </p>
          </div>
        ) : (
          children
        )}
      </main>
      {!print[product] && <p className="print-only p-8 text-lg">Printing is turned off for your role on {teamName}. Ask your head coach.</p>}
    </div>
  );
}
