"use client";

const boxes = (selector: string) => Array.from(document.querySelectorAll<HTMLInputElement>(selector));

/** Tick or untick every player shown, for the bulk bar. */
export function SelectAll({ form, count }: { form: string; count: number }) {
  return (
    <label className="flex items-center gap-2 text-sm">
      <input
        type="checkbox"
        aria-label={`Select all ${count} shown`}
        onChange={(e) => {
          for (const b of boxes(`input[type=checkbox][form="${form}"][name=ids]`)) b.checked = e.currentTarget.checked;
        }}
      />
      All {count} shown
    </label>
  );
}

/** On the season step: tick or untick everyone in one grade at once. */
export function GroupToggle({ form, group, label }: { form: string; group: string; label: string }) {
  return (
    <span className="flex gap-2 text-xs">
      <button type="button" className="underline" onClick={() => boxes(`#${form} input[data-group="${group}"]`).forEach((b) => (b.checked = true))}>
        Tick all {label}
      </button>
      <button type="button" className="underline" onClick={() => boxes(`#${form} input[data-group="${group}"]`).forEach((b) => (b.checked = false))}>
        Untick all {label}
      </button>
    </span>
  );
}
