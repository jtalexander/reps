import type { ReactNode } from "react";

/**
 * Player pages. Players never print the playbook: on paper these pages come
 * out as a short note instead of the plays. (A deterrent, not a lock: nothing
 * stops a phone from photographing a screen.)
 */
export default function StudyLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <div className="no-print flex flex-1 flex-col">{children}</div>
      <p className="print-only p-8 text-lg">The playbook can&rsquo;t be printed from a player account. Ask your coach.</p>
    </>
  );
}
