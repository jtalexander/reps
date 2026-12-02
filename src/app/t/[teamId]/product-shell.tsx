"use client";
/**
 * The frame around every coach page. Install, Breakdown and Prospect look
 * like separate apps: each has its own name and menu, with a switch between them.
 * Which one you are in comes from the page's address.
 *
 * Install's menu is five items (Home, Playbook, Teach, Players, Settings); the
 * middle three open a short list. Breakdown and Prospect are small enough for a
 * flat row of tabs.
 */
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";

export type ProductKey = "install" | "breakdown" | "prospect";

type Item = readonly [href: string, label: string, note?: string];
/** A top-menu entry: a page, or a group that opens a list of pages. */
type Entry = { label: string; href: string } | { label: string; items: ReadonlyArray<Item> };

const INSTALL_MENU: ReadonlyArray<Entry> = [
  { label: "Home", href: "" },
  {
    label: "Playbook",
    items: [
      ["/plays", "Plays", "Every play, offense and defense"],
      ["/uploads", "Upload pages", "A playbook PDF, split into plays"],
      ["/media", "Pictures and video", "Signals and how-to clips"],
      ["/plays/formations", "Formations"],
      ["/plays/blocking", "Blocking schemes"],
      ["/plays/naming", "Naming rules"],
    ],
  },
  {
    label: "Teach",
    items: [
      ["/install", "This week's install", "What players study this week"],
      ["/gameplan", "Game plan", "Plays for one opponent"],
      ["/teach", "Lessons", "Topics, lessons and questions"],
      ["/sets", "Study sets", "Assigned practice and grades"],
      ["/basics", "Football basics"],
    ],
  },
  {
    label: "Players",
    items: [
      ["/roster", "Roster", "Names, numbers, accounts"],
      ["/results", "Results", "Quiz scores and study time"],
      ["/messages", "Messages", "Questions from players"],
    ],
  },
  { label: "Settings", href: "/settings" },
];

const TABS: Record<Exclude<ProductKey, "install">, ReadonlyArray<readonly [string, string]>> = {
  breakdown: [
    ["/breakdown", "Home"],
    ["/scout", "Scout"],
    ["/schedule", "Schedule"],
    ["/film", "Film"],
    ["/roster", "Roster"],
    ["/settings", "Settings"],
  ],
  prospect: [
    ["/prospect", "Players"],
    ["/prospect/camps", "Camps"],
    ["/prospect/settings", "Public page"],
    ["/roster", "Roster"],
    ["/settings", "Settings"],
  ],
};

const BREAKDOWN_PATHS = ["/breakdown", "/scout", "/schedule", "/film"];
const SHARED_PATHS = ["/roster", "/settings"];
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
  /** players' messages this coach hasn't read; null when the coach doesn't answer messages */
  unread: number | null;
  children: ReactNode;
}

/** Whether the page at `rest` is `href` or under it, and no other listed page is a closer match. */
function isAt(rest: string, href: string, all: readonly string[]): boolean {
  if (href === "") return rest === "";
  const under = (h: string) => rest === h || rest.startsWith(`${h}/`);
  return under(href) && !all.some((o) => o !== href && o.startsWith(`${href}/`) && under(o));
}

const topClass = (on: boolean) =>
  `flex shrink-0 items-center gap-1 rounded px-3 py-2 font-label text-sm font-bold tracking-widest uppercase ${on ? "bg-brand text-brand-ink" : "text-muted hover:text-ink"}`;

/** One group of the menu: a button that opens its list of pages. */
function MenuGroup({ label, items, base, rest, all, open, onToggle }: { label: string; items: ReadonlyArray<Item>; base: string; rest: string; all: readonly string[]; open: boolean; onToggle: () => void }) {
  const here = items.some(([h]) => isAt(rest, h, all));
  const id = `menu-${label.toLowerCase()}`;
  return (
    <div className="relative">
      <button type="button" className={topClass(here)} aria-expanded={open} aria-controls={id} onClick={onToggle}>
        {label}
        <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden className={`transition-transform ${open ? "rotate-180" : ""}`}>
          <path d="M2 4l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.8" />
        </svg>
      </button>
      {open && (
        <div id={id} className="absolute left-0 top-full z-30 mt-1 flex w-72 flex-col rounded-lg border border-line bg-card-2 p-1.5 shadow-xl">
          {items.map(([href, name, note]) => {
            const on = isAt(rest, href, all);
            return (
              <Link key={href} href={base + href} aria-current={on ? "page" : undefined} className={`flex flex-col rounded px-3 py-2 ${on ? "bg-brand/15 text-brand" : "hover:bg-card"}`}>
                <span className="text-sm font-semibold">{name}</span>
                {note && <span className="text-xs text-muted">{note}</span>}
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}

export function ProductShell({ teamId, teamName, products, print, unread, children }: ShellProps) {
  const path = usePathname();
  const base = `/t/${teamId}`;
  const rest = path.startsWith(base) ? path.slice(base.length) : "";
  const under = (hrefs: readonly string[]) => hrefs.some((h) => rest === h || rest.startsWith(`${h}/`));
  const shared = under(SHARED_PATHS);
  // a shared page (Roster, Settings) stays in the app you came from; the address can't say which, so it shows the first app the school has
  const product: ProductKey = under(PROSPECT_PATHS) ? "prospect" : under(BREAKDOWN_PATHS) ? "breakdown" : shared && !products.install && products.breakdown ? "breakdown" : "install";
  const locked = !products[product] && !shared && rest !== "/breakdown";
  const owned = (["install", "breakdown", "prospect"] as const).filter((p) => products[p]).map((p) => NAME[p]);

  // one menu open at a time; it closes on a new page, a tap outside it, or Escape
  // (the open menu remembers the page it was opened on, so moving to another page closes it)
  const [opened, setOpened] = useState<{ label: string; path: string } | null>(null);
  const open = opened && opened.path === path ? opened.label : null;
  const setOpen = (label: string | null) => setOpened(label ? { label, path } : null);
  const menuRef = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setOpened(null);
    };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpened(null);
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);

  const installHrefs = INSTALL_MENU.flatMap((e) => ("items" in e ? e.items.map(([h]) => h) : [e.href]));
  const tabs = product === "install" ? [] : TABS[product];
  const tabHrefs = tabs.map(([h]) => h);

  return (
    <div className="flex flex-1 flex-col" data-product={product}>
      <header className="sticky top-0 z-20 border-b border-line bg-bg/95 backdrop-blur print:hidden">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 pt-3 pb-2">
          <Link href={base + HOME[product]} className="flex min-w-0 flex-col leading-none">
            <span className="truncate font-display text-xl font-black tracking-wide uppercase">{teamName}</span>
            <span className="font-display text-sm font-black tracking-wide text-brand uppercase">RepWon {NAME[product]}</span>
          </Link>
          <div className="flex items-center gap-3">
            {unread !== null && (
              <Link href={`${base}/messages`} aria-label={unread ? `Messages, ${unread} unread` : "Messages"} className="relative inline-flex h-10 w-10 items-center justify-center rounded-lg border border-line hover:border-ink">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                  <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
                </svg>
                {unread > 0 && <span className="absolute -top-1.5 -right-1.5 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-brand px-1 text-[11px] font-bold text-brand-ink">{unread > 99 ? "99+" : unread}</span>}
              </Link>
            )}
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
        {product === "install" ? (
          <nav ref={menuRef} aria-label="Install pages" className="mx-auto flex max-w-6xl flex-wrap gap-1 px-2 pb-2">
            {INSTALL_MENU.map((e) =>
              "items" in e ? (
                <MenuGroup key={e.label} label={e.label} items={e.items} base={base} rest={rest} all={installHrefs} open={open === e.label} onToggle={() => setOpen(open === e.label ? null : e.label)} />
              ) : (
                <Link key={e.label} href={base + e.href} aria-current={isAt(rest, e.href, installHrefs) ? "page" : undefined} className={topClass(isAt(rest, e.href, installHrefs))}>
                  {e.label}
                </Link>
              ),
            )}
          </nav>
        ) : (
          <nav aria-label={`${NAME[product]} pages`} className="mx-auto flex max-w-6xl gap-1 overflow-x-auto px-2 font-label text-xs font-bold tracking-widest uppercase">
            {tabs.map(([href, label]) => {
              const active = isAt(rest, href, tabHrefs);
              return (
                <Link key={href} href={base + href} className={`shrink-0 border-b-2 px-3 py-2.5 ${active ? "border-brand text-brand" : "border-transparent text-muted hover:text-ink"}`}>
                  {label}
                </Link>
              );
            })}
          </nav>
        )}
      </header>
      <main className={`mx-auto w-full max-w-6xl flex-1 px-4 py-6 ${print[product] ? "" : "no-print"}`}>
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
