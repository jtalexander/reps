"use client";
/** A button that opens a short list of links: "+ New", "Print", "Playbook tools". One tap outside or Escape closes it. */
import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";

export interface MenuLink {
  href: string;
  label: string;
  note?: string;
  /** shown greyed out with this reason, not as a link (e.g. printing is off for the coach's role) */
  off?: string;
}

export function MenuButton({ label, items, primary, align = "right" }: { label: string; items: MenuLink[]; primary?: boolean; align?: "left" | "right" }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const id = useId();
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);
  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen(!open)}
        className={`flex h-10 items-center gap-1.5 rounded-lg px-3.5 text-sm ${primary ? "bg-brand font-bold text-brand-ink hover:opacity-90" : "border border-line bg-card font-semibold hover:border-ink"}`}
      >
        {label}
        <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden className={`transition-transform ${open ? "rotate-180" : ""}`}>
          <path d="M2 4l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.8" />
        </svg>
      </button>
      {open && (
        <div id={id} className={`absolute top-full z-30 mt-1 flex w-64 flex-col rounded-lg border border-line bg-card-2 p-1.5 shadow-xl ${align === "right" ? "right-0" : "left-0"}`}>
          {items.map((it) =>
            it.off ? (
              <span key={it.label} className="flex cursor-not-allowed flex-col rounded px-3 py-2 text-muted/60" title={it.off} aria-disabled="true">
                <span className="text-sm font-semibold">{it.label}</span>
                <span className="text-xs">{it.off}</span>
              </span>
            ) : (
              <Link key={it.label} href={it.href} onClick={() => setOpen(false)} className="flex flex-col rounded px-3 py-2 hover:bg-card">
                <span className="text-sm font-semibold">{it.label}</span>
                {it.note && <span className="text-xs text-muted">{it.note}</span>}
              </Link>
            ),
          )}
        </div>
      )}
    </div>
  );
}
