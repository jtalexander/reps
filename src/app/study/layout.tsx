import Link from "next/link";
import type { ReactNode } from "react";
import { scoutInstall } from "@/breakdown/scout/service";
import { messagingOn, playerUnread } from "@/server/messages";
import { currentPlayer } from "@/server/player-session";
import { listTeachMedia } from "@/server/teach-media";
import { hasProduct } from "@/shared/access/server";
import { leaveAction } from "./actions";
import { StudyNav, type NavItem } from "./study-nav";

/**
 * The frame around every player page: who you are, and a menu to everything
 * you can do. On a phone the menu is a row under the header; on a laptop it
 * is a column down the side with the page beside it, using the whole screen.
 *
 * Players never print the playbook: on paper these pages come out as a short
 * note instead of the plays. (A deterrent, not a lock: nothing stops a phone
 * from photographing a screen.)
 */
export default async function StudyLayout({ children }: { children: ReactNode }) {
  const me = await currentPlayer();
  // not signed in yet: the page itself sends them to join
  if (!me) return <div className="no-print flex flex-1 flex-col">{children}</div>;
  const teamId = me.team.id;
  const [messagesOn, breakdown, prospect, signals] = await Promise.all([messagingOn(teamId), hasProduct(teamId, "breakdown"), hasProduct(teamId, "prospect"), listTeachMedia(teamId, { purpose: "signal" })]);
  const [unread, scout] = await Promise.all([messagesOn ? playerUnread(teamId, me.player) : 0, breakdown ? scoutInstall(teamId) : []]);
  const items: NavItem[] = [
    { href: "/study", label: "Home" },
    { href: "/study/plays", label: "My plays" },
    ...(messagesOn ? [{ href: "/study/messages", label: "Messages", badge: unread }] : []),
    ...(signals.length ? [{ href: "/study/signals", label: "Signals" }] : []),
    ...(scout.length ? [{ href: "/study/scout", label: "Scout cards" }] : []),
    { href: "/study/ask", label: "Ask the playbook" },
    ...(prospect ? [{ href: "/study/prospect", label: "My development" }] : []),
    { href: "/study/account", label: "My account" },
  ];
  return (
    <>
      <div className="no-print flex flex-1 flex-col lg:flex-row">
        <header className="sticky top-0 z-20 border-b border-line bg-bg/95 backdrop-blur lg:h-dvh lg:w-64 lg:shrink-0 lg:border-r lg:border-b-0">
          <div className="flex items-center justify-between gap-3 px-4 pt-3 pb-2 lg:flex-col lg:items-start lg:gap-1 lg:px-5 lg:pt-6 lg:pb-5">
            <Link href="/study" className="flex min-w-0 flex-col leading-tight">
              <span className="truncate font-label text-xs font-bold tracking-widest text-brand uppercase">{me.team.name}</span>
              <span className="truncate font-display text-xl font-black tracking-wide uppercase lg:text-2xl">
                {me.player.name}
                {me.player.jersey ? <span className="text-muted"> #{me.player.jersey}</span> : null}
              </span>
            </Link>
            <span className="shrink-0 bg-brand px-2 py-0.5 font-label text-sm font-bold tracking-widest text-brand-ink">{me.position}</span>
          </div>
          <StudyNav items={items} />
          <div className="hidden px-5 pt-6 text-sm text-muted lg:flex lg:flex-col lg:gap-2">
            <Link href="/privacy" className="underline">
              Privacy
            </Link>
            <form action={leaveAction}>
              <button className="underline">Sign out</button>
            </form>
          </div>
        </header>
        <div className="flex min-w-0 flex-1 flex-col">{children}</div>
      </div>
      <p className="print-only p-8 text-lg">The playbook can&rsquo;t be printed from a player account. Ask your coach.</p>
    </>
  );
}
