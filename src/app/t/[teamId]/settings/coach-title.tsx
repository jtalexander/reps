"use client";

import { useState } from "react";
import { COACH_TITLES, OTHER_TITLE } from "./coach-titles";

/**
 * The title fields inside a coach's title form. A plain dropdown, so every title
 * is always offered whatever is saved now; "Other…" opens a box to type one.
 */
export function CoachTitleFields({ name, title }: { name: string; title: string }) {
  const listed = title === "" || (COACH_TITLES as readonly string[]).includes(title);
  const [pick, setPick] = useState(listed ? title : OTHER_TITLE);
  return (
    <>
      <select name="pick" value={pick} onChange={(e) => setPick(e.target.value)} className="input h-9 w-auto py-1 text-sm" aria-label={`${name}'s title`}>
        <option value="">No title</option>
        {COACH_TITLES.map((t) => (
          <option key={t} value={t}>
            {t}
          </option>
        ))}
        <option value={OTHER_TITLE}>Other…</option>
      </select>
      {pick === OTHER_TITLE && (
        <input name="custom" defaultValue={listed ? "" : title} maxLength={40} className="input h-9 w-44 text-sm" placeholder="Type a title" aria-label={`${name}'s title, typed`} autoFocus={listed} required />
      )}
    </>
  );
}
