"use client";

import { useState, useTransition } from "react";
import { COACH_TITLES, OTHER_TITLE } from "./coach-titles";

/**
 * A coach's title: a plain dropdown, so every title is always offered whatever is
 * saved now; "Other…" opens a box to type one. Submitted by hand rather than as a
 * form action, because React resets a form after its action runs and the dropdown
 * would jump back to "No title" until the page was reloaded.
 */
export function CoachTitleForm({ name, title, save }: { name: string; title: string; save: (fd: FormData) => Promise<void> }) {
  const listed = title === "" || (COACH_TITLES as readonly string[]).includes(title);
  const [pick, setPick] = useState(listed ? title : OTHER_TITLE);
  const [saving, start] = useTransition();
  const [saved, setSaved] = useState(false);
  return (
    <form
      className="flex flex-wrap items-center gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        const fd = new FormData(e.currentTarget);
        setSaved(false);
        start(async () => {
          await save(fd);
          setSaved(true);
        });
      }}
    >
      <select
        name="pick"
        value={pick}
        onChange={(e) => {
          setPick(e.target.value);
          setSaved(false);
        }}
        className="input h-9 w-auto py-1 text-sm"
        aria-label={`${name}'s title`}
      >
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
      <button className="text-sm underline" disabled={saving}>
        {saving ? "Saving…" : "Save"}
      </button>
      {saved && (
        <span role="status" className="text-xs text-ok">
          Saved
        </span>
      )}
    </form>
  );
}
