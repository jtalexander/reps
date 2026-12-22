/**
 * The game-day play sheet of one game plan: sections the coach names and
 * orders ("Openers", "3rd and short", "TRIPS", "Good against Cover 3"), each a
 * list of the plan's plays in the order he wants to read them. Coaches don't
 * build sheets the same way, so a section is only a name and a list: Reps can
 * lay the sections out from any grouping to start, and the coach changes them
 * freely. A play may sit in several sections. The wristband is the sheet's
 * calls.
 */
import { z } from "zod";
import { FACET_LABEL, GROUP_BY, groupPlays, type Facet, type GroupBy, type PlayFacets } from "./facets";

export const MAX_SECTIONS = 30;
export const MAX_PER_SECTION = 80;

/**
 * What fills a section by itself: a play belongs when, for every tag listed,
 * it has one of the values ("formation TRIPS or BUNCH, and play type run").
 */
export const SectionRuleSchema = z.partialRecord(z.enum(GROUP_BY), z.array(z.string().min(1).max(60)).min(1).max(20));
export type SectionRule = z.infer<typeof SectionRuleSchema>;

export const SheetSectionSchema = z.object({
  id: z.string().min(1).max(16),
  name: z.string().trim().min(1).max(40),
  /** the coach's order, and plays he put here by hand */
  playIds: z.array(z.string().uuid()).max(MAX_PER_SECTION),
  /** with a rule, the plan's plays that fit are here too (after the ones he ordered) */
  rule: SectionRuleSchema.optional(),
  /** plays that fit the rule but that he took out of this section */
  skip: z.array(z.string().uuid()).max(300).optional(),
});
export const PlaySheetSchema = z.object({ sections: z.array(SheetSectionSchema).max(MAX_SECTIONS) });
export type SheetSection = z.infer<typeof SheetSectionSchema>;
export type PlaySheet = z.infer<typeof PlaySheetSchema>;
export const EMPTY_SHEET: PlaySheet = { sections: [] };

/** Section names coaches commonly add by hand. */
export const COMMON_SECTIONS = ["Openers", "1st and 10", "2nd and long", "3rd and short", "3rd and long", "Red zone", "Goal line", "2-point", "Shots", "Backed up", "4-minute", "2-minute"];

const uniq = <T>(list: T[]) => [...new Set(list)];
const sectionId = (taken: Set<string>) => {
  let n = taken.size + 1;
  while (taken.has(`s${n}`)) n++;
  return `s${n}`;
};

/** A sheet kept honest: only the plan's plays, each once per section, ids unique. */
export function cleanSheet(sheet: PlaySheet | null | undefined, planIds: string[]): PlaySheet {
  const ok = new Set(planIds);
  const ids = new Set<string>();
  const sections: SheetSection[] = [];
  for (const s of sheet?.sections ?? []) {
    const id = ids.has(s.id) ? sectionId(ids) : s.id;
    ids.add(id);
    const rule = s.rule && Object.keys(s.rule).length ? s.rule : undefined;
    sections.push({ id, name: s.name, playIds: uniq(s.playIds).filter((p) => ok.has(p)), ...(rule ? { rule, skip: uniq(s.skip ?? []).filter((p) => ok.has(p)) } : {}) });
  }
  return { sections };
}

/** Whether a play fits a section's rule. */
export function fitsRule(facets: PlayFacets, rule: SectionRule): boolean {
  const tags = Object.entries(rule) as Array<[GroupBy, string[]]>;
  return tags.length > 0 && tags.every(([f, values]) => (facets[f] ?? []).some((v) => values.includes(v.value)));
}

/** A rule in words: "Formation: TRIPS or BUNCH · Play type: Run". */
export function ruleText(rule: SectionRule, labels: Partial<Record<GroupBy, Record<string, string>>> = {}): string {
  return (Object.entries(rule) as Array<[GroupBy, string[]]>).map(([f, values]) => `${FACET_LABEL[f as Facet]}: ${values.map((v) => labels[f]?.[v] ?? v).join(" or ")}`).join(" · ");
}

/**
 * The sheet as it reads today: each section's plays worked out. A section
 * with a rule holds the plays the coach ordered or added, then every other
 * play in the plan that fits, less the ones he took out. Use this before
 * reading playIds anywhere a sheet is shown, printed or put on a band.
 */
export function resolveSheet(sheet: PlaySheet, plays: Array<{ id: string; facets: PlayFacets }>): PlaySheet {
  const inPlan = new Set(plays.map((p) => p.id));
  return {
    sections: sheet.sections.map((s) => {
      const mine = s.playIds.filter((id) => inPlan.has(id));
      if (!s.rule) return { ...s, playIds: mine };
      const out = new Set([...mine, ...(s.skip ?? [])]);
      const fit = plays.filter((p) => !out.has(p.id) && fitsRule(p.facets, s.rule!)).map((p) => p.id);
      return { ...s, playIds: [...mine, ...fit].slice(0, MAX_PER_SECTION) };
    }),
  };
}

/** A plan's sheet as it reads today, from the plan's stored sheet, its play ids and the playbook. */
export function planSheet(sheet: PlaySheet | null | undefined, planIds: string[], playbook: Array<{ id: string; facets: PlayFacets }>): PlaySheet {
  const byId = new Map(playbook.map((p) => [p.id, p]));
  const plays = planIds.flatMap((id) => (byId.has(id) ? [byId.get(id)!] : []));
  return resolveSheet(
    cleanSheet(
      sheet,
      plays.map((p) => p.id),
    ),
    plays,
  );
}

/**
 * Lay the sheet out from one grouping: a section per group, plays in plan
 * order. Each group's section keeps its rule, so a play added to the plan
 * later lands in it; the last section (plays with no value) is a plain list.
 */
export function buildSheet(rows: Array<{ id: string; facets: PlayFacets }>, by: GroupBy, noneLabel: string): PlaySheet {
  const groups = groupPlays(rows, by, noneLabel).slice(0, MAX_SECTIONS);
  return {
    sections: groups.map((g, i) => ({
      id: `s${i + 1}`,
      name: g.label.slice(0, 40),
      playIds: g.rows.map((r) => r.id).slice(0, MAX_PER_SECTION),
      ...(g.value ? { rule: { [by]: [g.value] } as SectionRule, skip: [] } : {}),
    })),
  };
}

/** A sheet layout kept for the team: section names and what fills each (no plays). */
export const SheetTemplateSchema = z.array(z.object({ name: z.string().trim().min(1).max(40), rule: SectionRuleSchema.optional() })).max(MAX_SECTIONS);
export type SheetTemplate = z.infer<typeof SheetTemplateSchema>;

/** Start a plan's sheet from the team's layout: its sections in its order, filled by their rules. */
export function sheetFromTemplate(template: SheetTemplate): PlaySheet {
  return { sections: template.map((t, i) => ({ id: `s${i + 1}`, name: t.name, playIds: [], ...(t.rule && Object.keys(t.rule).length ? { rule: t.rule, skip: [] } : {}) })) };
}

/** Every play on the sheet once, in the order it is first read. */
export const sheetOrder = (sheet: PlaySheet): string[] => uniq(sheet.sections.flatMap((s) => s.playIds));

/** The plan's plays that are in no section yet. */
export function offSheet(sheet: PlaySheet, planIds: string[]): string[] {
  const on = new Set(sheetOrder(sheet));
  return planIds.filter((id) => !on.has(id));
}

const move = <T>(list: T[], from: number, by: number): T[] => {
  const to = from + by;
  if (from < 0 || to < 0 || to >= list.length) return list;
  const next = [...list];
  const [x] = next.splice(from, 1);
  next.splice(to, 0, x!);
  return next;
};
const inSection = (sheet: PlaySheet, id: string, change: (s: SheetSection) => SheetSection): PlaySheet => ({ sections: sheet.sections.map((s) => (s.id === id ? change(s) : s)) });

export function addSection(sheet: PlaySheet, name: string): PlaySheet {
  const n = name.replace(/\s+/g, " ").trim().slice(0, 40);
  if (!n || sheet.sections.length >= MAX_SECTIONS) return sheet;
  return { sections: [...sheet.sections, { id: sectionId(new Set(sheet.sections.map((s) => s.id))), name: n, playIds: [] }] };
}
export const removeSection = (sheet: PlaySheet, id: string): PlaySheet => ({ sections: sheet.sections.filter((s) => s.id !== id) });
export const renameSection = (sheet: PlaySheet, id: string, name: string): PlaySheet => {
  const n = name.replace(/\s+/g, " ").trim().slice(0, 40);
  return n ? inSection(sheet, id, (s) => ({ ...s, name: n })) : sheet;
};
/** Move a section up (-1) or down (+1). */
export const moveSection = (sheet: PlaySheet, id: string, by: -1 | 1): PlaySheet => ({ sections: move(sheet.sections, sheet.sections.findIndex((s) => s.id === id), by) });
export const addPlay = (sheet: PlaySheet, id: string, playId: string): PlaySheet =>
  inSection(sheet, id, (s) =>
    s.playIds.includes(playId) || s.playIds.length >= MAX_PER_SECTION ? s : { ...s, playIds: [...s.playIds, playId], ...(s.skip ? { skip: s.skip.filter((p) => p !== playId) } : {}) },
  );
/** Take a play out of a section; a section with a rule remembers it, so the rule doesn't put it back. */
export const removePlay = (sheet: PlaySheet, id: string, playId: string): PlaySheet =>
  inSection(sheet, id, (s) => ({ ...s, playIds: s.playIds.filter((p) => p !== playId), ...(s.rule ? { skip: uniq([...(s.skip ?? []), playId]).slice(-300) } : {}) }));
/**
 * Move a play up (-1) or down (+1) inside its section. `shown` is the section
 * as it reads (resolveSheet): moving a play the rule put there fixes the
 * whole order as the coach's.
 */
export const movePlay = (sheet: PlaySheet, id: string, playId: string, by: -1 | 1, shown?: string[]): PlaySheet =>
  inSection(sheet, id, (s) => {
    const order = shown ?? s.playIds;
    return { ...s, playIds: move(order, order.indexOf(playId), by) };
  });
/** Stop a section filling itself: it keeps the plays it shows now. */
export const dropRule = (sheet: PlaySheet, id: string, shown: string[]): PlaySheet => inSection(sheet, id, (s) => ({ id: s.id, name: s.name, playIds: shown }));
