/**
 * "Describe how you call it": a coach says in his own words how his team
 * calls plays, lays out its play sheet and uses its wristband, and Reps sets
 * that up. The model only ever fills in settings (this file's draft); it
 * never writes or changes a play. Everything the model returns is cleaned
 * here against what the team's playbook really has, the coach sees it on his
 * own plays before it is saved, and from then on the settings are applied by
 * rule (domain/calling.ts, domain/play-sheet.ts) with no model involved.
 */
import { z } from "zod";
import { signalKey } from "./calling";
import { GROUP_BY, type GroupBy } from "./facets";
import { MAX_SECTIONS, SheetTemplateSchema, type SectionRule, type SheetTemplate } from "./play-sheet";
import { CALL_PARTS, type Band, type Calling, type Wristband } from "./wristband";

/** What the model is asked to return. Plain types only: it is a structured-output schema. */
export const SystemDraftSchema = z.object({
  /** two or three plain sentences to the coach: what was set up */
  summary: z.string(),
  /** the parts of a call in the order they are said */
  parts: z.array(z.enum(CALL_PARTS)),
  /** how the formation is said, when it is one of the parts */
  formation: z.enum(["name", "code", "none"]),
  /** the play: a number looked up on the band, or the play's own word */
  play: z.enum(["number", "word"]),
  /** a number per play, or one per concept (the same number from any formation) */
  numbers_by: z.enum(["play", "concept"]),
  /** numbers 1, 2, 3 or three-digit codes the other sideline can't read */
  numbering: z.enum(["order", "code"]),
  /** the band: a numbered list, a grid of row word and column number, or rotating cards A/B/C */
  style: z.enum(["list", "grid", "cards"]),
  grid_rows: z.array(z.string()),
  code_words: z.array(z.object({ formation: z.string(), words: z.array(z.string()) })),
  dummy_words: z.array(z.string()),
  dummies: z.number(),
  live_words: z.array(z.string()),
  dead_words: z.array(z.string()),
  signals: z.array(z.object({ kind: z.enum(["formation", "digit", "word"]), of: z.string(), signal: z.string() })),
  /** drawings on the QB and coach card, or words only */
  drawings: z.boolean(),
  color_by: z.enum(["none", "type", "formation"]),
  /** the play sheet's sections in order; rules say which plays fill each (none = the coach fills it by hand) */
  sections: z.array(z.object({ name: z.string(), rules: z.array(z.object({ tag: z.enum(GROUP_BY), values: z.array(z.string()) })) })),
  /** each thing the coach asked for that these settings cannot do, in plain words */
  cannot: z.array(z.string()),
});
export type SystemDraft = z.infer<typeof SystemDraftSchema>;

/** What the team's playbook has, so the model only uses real values and the cleaner can check them. */
export interface SystemContext {
  /** tag -> the values plays have, with their labels */
  values: Record<GroupBy, Array<{ value: string; label: string }>>;
  /** formation words as calls split them ("TRIPS RIGHT") */
  formations: string[];
  /** play words as calls split them ("SMASH") */
  playWords: string[];
  /** a sample of play names */
  sample: string[];
}

/** The setup as proposed to the coach, and as saved. */
export interface SystemSetup {
  summary: string;
  calling: Pick<Calling, "recipe" | "formation" | "play" | "codeWords" | "dummyWords" | "dummies" | "live" | "dead" | "signals">;
  band: Pick<Band, "style" | "gridRows" | "qbDrawings" | "colorBy">;
  team: Pick<Wristband, "numbersBy" | "numbering">;
  sheet: SheetTemplate;
  cannot: string[];
}

const SetupSchema = z.object({
  summary: z.string().max(600),
  calling: z.object({
    recipe: z.array(z.enum(CALL_PARTS)).max(8),
    formation: z.enum(["name", "code", "none"]),
    play: z.enum(["number", "word"]),
    codeWords: z.record(z.string().max(60), z.array(z.string().min(1).max(20)).max(8)),
    dummyWords: z.array(z.string().min(1).max(20)).max(30),
    dummies: z.number().int().min(0).max(3),
    live: z.array(z.string().min(1).max(20)).max(6),
    dead: z.array(z.string().min(1).max(20)).max(6),
    signals: z.record(z.string().max(70), z.string().max(80)),
  }),
  band: z.object({ style: z.enum(["list", "grid", "cards"]), gridRows: z.array(z.string().min(1).max(20)).min(1).max(10), qbDrawings: z.boolean(), colorBy: z.enum(["none", "type", "formation"]) }),
  team: z.object({ numbersBy: z.enum(["play", "concept"]), numbering: z.enum(["order", "code"]) }),
  sheet: SheetTemplateSchema,
  cannot: z.array(z.string().max(300)).max(12),
});
/** A setup sent back by the browser, checked before it is saved. */
export const parseSetup = (raw: unknown): SystemSetup => SetupSchema.parse(raw);

/** What the team keeps: the coach's words and what was set up from them. */
export const CallSystemSchema = z.object({
  description: z.string().max(4000),
  summary: z.string().max(600),
  sheet: SheetTemplateSchema,
  cannot: z.array(z.string().max(300)).max(12),
  savedAt: z.string().max(40),
});
export type CallSystem = z.infer<typeof CallSystemSchema>;

const word = (v: unknown) =>
  String(v ?? "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 20);
const words = (list: unknown[], max: number) => [...new Set(list.map(word).filter(Boolean).map((w) => w.toUpperCase()))].slice(0, max);
const line = (v: unknown, max: number) =>
  String(v ?? "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);

/**
 * The model's draft made safe to show and save: only real formations, tags
 * and values; lists capped; a section whose rule names nothing the playbook
 * has is kept as a section the coach fills by hand, and said so.
 */
export function cleanDraft(draft: SystemDraft, ctx: SystemContext, current: Pick<Band, "gridRows">): SystemSetup {
  const cannot = draft.cannot.map((c) => line(c, 300)).filter(Boolean);
  // the call: each part once; a number or word for the play is always in it
  let recipe = [...new Set(draft.parts)];
  if (!recipe.includes("play")) recipe.push("play");
  if (draft.formation === "none") recipe = recipe.filter((p) => p !== "formation");
  // the plain order is the default: store nothing for it
  const plain = recipe.length <= 2 && recipe.every((p, i) => p === (recipe.length === 1 ? "play" : ["formation", "play"][i]));
  const known = new Map(ctx.formations.map((f) => [f.toUpperCase(), f.toUpperCase()]));
  const codeWords: Record<string, string[]> = {};
  for (const c of draft.code_words) {
    const f = known.get(line(c.formation, 60).toUpperCase());
    const w = words(c.words, 8);
    if (f && w.length) codeWords[f] = w;
  }
  const useCodes = draft.formation === "code" && Object.keys(codeWords).length > 0;
  if (draft.formation === "code" && !useCodes) cannot.push("Code words for formations: none of the formations named are in your playbook, so formations are said by name. Add code words on the wristband page.");
  const signals: Record<string, string> = {};
  for (const s of draft.signals.slice(0, 60)) {
    const of = line(s.of, 60);
    const looks = line(s.signal, 80);
    if (!of || !looks) continue;
    if (s.kind === "formation") {
      if (known.has(of.toUpperCase())) signals[signalKey.formation(of)] = looks;
    } else if (s.kind === "digit") {
      if (/^\d$/.test(of)) signals[signalKey.digit(of)] = looks;
    } else signals[signalKey.word(of)] = looks;
  }
  const gridRows = words(draft.grid_rows, 10);

  // the sheet: rules only on tags and values the playbook has
  const sheet: SheetTemplate = [];
  const names = new Set<string>();
  for (const s of draft.sections.slice(0, MAX_SECTIONS)) {
    const name = line(s.name, 40);
    if (!name || names.has(name.toLowerCase())) continue;
    names.add(name.toLowerCase());
    const rule: SectionRule = {};
    let lost = false;
    for (const r of s.rules) {
      const have = ctx.values[r.tag] ?? [];
      const values = [
        ...new Set(
          r.values.flatMap((v) => {
            const t = line(v, 60).toLowerCase();
            const hit = have.find((h) => h.value.toLowerCase() === t) ?? have.find((h) => h.label.toLowerCase() === t);
            return hit ? [hit.value] : [];
          }),
        ),
      ].slice(0, 20);
      if (values.length) rule[r.tag] = [...new Set([...(rule[r.tag] ?? []), ...values])];
      else lost = true;
    }
    if (lost) cannot.push(`“${name}” can't fill itself: no play in your playbook is tagged the way it needs, so it's a section you fill by hand.`);
    sheet.push(!lost && Object.keys(rule).length ? { name, rule } : { name });
  }

  return {
    summary: line(draft.summary, 600),
    calling: {
      recipe: plain ? [] : recipe,
      formation: draft.formation === "code" ? (useCodes ? "code" : "name") : draft.formation,
      play: draft.play,
      codeWords,
      dummyWords: words(draft.dummy_words, 30),
      dummies: Math.max(0, Math.min(3, Math.round(Number(draft.dummies) || 0))),
      live: words(draft.live_words, 6),
      dead: words(draft.dead_words, 6),
      signals,
    },
    band: { style: draft.style, gridRows: gridRows.length ? gridRows : current.gridRows, qbDrawings: Boolean(draft.drawings), colorBy: draft.color_by },
    team: { numbersBy: draft.numbers_by, numbering: draft.numbering },
    sheet,
    cannot: [...new Set(cannot)].slice(0, 12),
  };
}

/** What the model is told. */
export const SYSTEM_PROMPT = `You set up a football team's play-calling settings from a coach's description. You never write, rename or change plays. You only choose settings.

You are given the coach's description and what his playbook contains (formation words, play words, tags and their values, sample play names). Return the settings that match how he says he works.

The call. "parts" is what is said, in order, from: formation, strength (left or right, when the formation name doesn't already say it), motion, play, concept. "play" is either the play's own word, or a number the player looks up on his wristband. If the coach says the play's name itself is what he calls, use play "word". If players look a number up on the band, use "number". Leave a part out if he doesn't say it. Use "code" for the formation only if he gives code words for formations.

Numbers. "numbers_by" is "concept" when the same number means the same play from any formation, else "play". "numbering" is "code" only if he wants numbers the other sideline can't read.

The band. "list" is a numbered list. "grid" is a row word and a column number ("BLUE 3"); give his row words in grid_rows if he names them. "cards" is rotating cards A, B, C.

Dummy, live and dead words, and signals: fill these only from what he says. For a signal, "of" is the formation word, a digit 0-9, or a play word, and "signal" is what it looks like in his words. Never invent a signal or a word.

The play sheet. "sections" are his sheet's sections in his order. A section fills itself when you give it rules: each rule is a tag and the values a play must have one of; a play must satisfy every rule. Use only tags and values from the playbook list you are given, written exactly as given. A section for a situation the playbook has no tag for (a down and distance, the red zone, openers) gets no rules: the coach fills it by hand. Do not approximate a situation with a different tag.

"cannot": every part of his description these settings cannot do, one plain sentence each, saying what he should do instead if there is a way. Never approximate silently. If he asks for a number whose digits mean something (back and hole, for example) and plays are not numbered that way already, say so here.

"summary": two or three plain sentences to the coach saying what you set up. No jargon about settings or fields.`;

/** The user turn: the coach's words, then what his playbook has. */
export function systemPromptFor(description: string, ctx: SystemContext): string {
  const tags = GROUP_BY.map((t) => `${t}: ${(ctx.values[t] ?? []).map((v) => (v.label === v.value ? v.value : `${v.value} (${v.label})`)).join(", ") || "(no plays tagged)"}`).join("\n");
  return `The coach's description:\n"""\n${description}\n"""\n\nFormation words in his calls: ${ctx.formations.join(", ") || "(none)"}\nPlay words in his calls: ${ctx.playWords.slice(0, 60).join(", ") || "(none)"}\n\nTags and their values (use the value before any parentheses):\n${tags}\n\nSample play names:\n${ctx.sample.join("\n")}`;
}
