/**
 * What a coach knows about a play that isn't in its drawing, and sorts a call
 * sheet by: the yards he expects from it, whether it goes into the boundary or
 * to the field, and (when Reps reads it wrong, or it hits the middle) its
 * direction. The coach sets these; Reps never guesses them.
 */
import { z } from "zod";

export const YARDS = [
  { value: "short", label: "1-3 yards" },
  { value: "medium", label: "4-7 yards" },
  { value: "long", label: "8-15 yards" },
  { value: "shot", label: "16+ yards (shot)" },
] as const;

export const FIELD_SIDES = [
  { value: "boundary", label: "Into the boundary" },
  { value: "field", label: "To the field" },
] as const;

export const DIRECTIONS = [
  { value: "left", label: "Left" },
  { value: "middle", label: "Middle" },
  { value: "right", label: "Right" },
] as const;

const values = <T extends readonly { value: string }[]>(list: T) => list.map((x) => x.value) as [T[number]["value"], ...T[number]["value"][]];

export const CallTagsSchema = z.object({
  yards: z.enum(values(YARDS)).optional(),
  field: z.enum(values(FIELD_SIDES)).optional(),
  dir: z.enum(values(DIRECTIONS)).optional(),
});
export type CallTags = z.infer<typeof CallTagsSchema>;
export type CallTag = keyof CallTags;

/** A change to some tags: a value sets it, null clears it, a tag left out stays. */
export const CallTagsPatchSchema = z.object({
  yards: z.enum(values(YARDS)).nullable().optional(),
  field: z.enum(values(FIELD_SIDES)).nullable().optional(),
  dir: z.enum(values(DIRECTIONS)).nullable().optional(),
});
export type CallTagsPatch = z.infer<typeof CallTagsPatchSchema>;

export function patchCallTags(current: CallTags | null | undefined, patch: CallTagsPatch): CallTags {
  const next: Record<string, string> = { ...(current ?? {}) };
  for (const [k, v] of Object.entries(patch)) {
    if (v === null) delete next[k];
    else if (v !== undefined) next[k] = v;
  }
  return CallTagsSchema.parse(next);
}

const label = (list: readonly { value: string; label: string }[], v: string | undefined) => list.find((x) => x.value === v)?.label ?? null;
export const yardsLabel = (v: string | undefined) => label(YARDS, v);
export const fieldLabel = (v: string | undefined) => label(FIELD_SIDES, v);
export const directionLabel = (v: string | undefined) => label(DIRECTIONS, v);
