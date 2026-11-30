"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";

export interface NavItem {
  href: string;
  label: string;
  /** a count to show beside the label (new messages) */
  badge?: number;
}

/**
 * The player's menu. On a phone it is a row that scrolls sideways under the
 * header; on a wider screen it is a column down the left side.
 */
export function StudyNav({ items }: { items: NavItem[] }) {
  const path = usePathname();
  const active = (href: string) => (href === "/study" ? path === "/study" || path.startsWith("/study/quiz") || path.startsWith("/study/practice") || path.startsWith("/study/set") : path === href || path.startsWith(`${href}/`));
  return (
    <nav aria-label="Player menu" className="flex gap-1 overflow-x-auto px-2 font-label text-xs font-bold tracking-widest uppercase lg:flex-col lg:gap-0.5 lg:overflow-visible lg:px-3 lg:text-sm">
      {items.map((item) => (
        <Link
          key={item.href}
          href={item.href}
          aria-current={active(item.href) ? "page" : undefined}
          className={`flex shrink-0 items-center justify-between gap-2 border-b-2 px-3 py-2.5 lg:border-b-0 lg:border-l-2 lg:py-2 ${active(item.href) ? "border-brand text-brand lg:bg-card" : "border-transparent text-muted hover:text-ink"}`}
        >
          {item.label}
          {item.badge ? <span className="rounded bg-brand px-1.5 py-0.5 text-[10px] font-bold text-brand-ink">{item.badge}</span> : null}
        </Link>
      ))}
    </nav>
  );
}
