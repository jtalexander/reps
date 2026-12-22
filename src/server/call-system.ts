/**
 * "Describe how you call it" (domain/call-system.ts): the coach's words go to
 * the model once, its draft is cleaned against the team's playbook, and the
 * coach sees it on his own plays before it is saved. The model sets settings
 * only: the band's way of calling, the team's numbering and the play sheet's
 * layout. It is never asked about, and never changes, a play.
 */
import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { eq } from "drizzle-orm";
import { db, type Db } from "@/db";
import { teams } from "@/db/schema";
import { cleanDraft, parseSetup, SYSTEM_PROMPT, SystemDraftSchema, systemPromptFor, CallSystemSchema, type CallSystem, type SystemContext, type SystemDraft, type SystemSetup } from "@/domain/call-system";
import { callKey, saidText, sayCall, splitCall } from "@/domain/calling";
import { GROUP_BY, type GroupBy } from "@/domain/facets";
import { fitsRule, ruleText } from "@/domain/play-sheet";
import { bandOf, BandSchema, type Band } from "@/domain/wristband";
import { MODEL } from "@/ingest/extract";
import { checkAi, recordUsage, withAi } from "@/teach/usage";
import { callExtras, playbookPlays, type PlaybookPlay } from "./playbook";
import { getWristband, saveBand, saveTeamCalling } from "./wristband";

export type SystemModel = (description: string, ctx: SystemContext) => Promise<SystemDraft>;

/** One structured call: the description and what the playbook has, in; settings, out. */
export const askSystem: SystemModel = async (description, ctx) => {
  await checkAi();
  const client = new Anthropic({ timeout: 3 * 60 * 1000, maxRetries: 2 });
  const res = await client.messages
    .parse({
      model: MODEL,
      max_tokens: 8000,
      system: SYSTEM_PROMPT,
      output_config: { effort: "medium", format: zodOutputFormat(SystemDraftSchema) },
      messages: [{ role: "user", content: systemPromptFor(description, ctx) }],
    })
    .catch((err: unknown) => {
      // the coach gets a plain sentence; the cause goes to the server log
      console.error("call system: model call failed", err);
      throw new Error("Reps couldn't read your description just now. Nothing was changed. Try again in a minute.");
    });
  await recordUsage(MODEL, res.usage, "calling");
  if (res.stop_reason === "refusal") throw new Error("Reps couldn't read that description. Try saying it another way.");
  if (res.stop_reason === "max_tokens" || !res.parsed_output) throw new Error("Reps couldn't finish setting that up. Try a shorter description.");
  return res.parsed_output;
};

const offense = (rows: PlaybookPlay[]) => rows.filter((r) => r.facets.side?.[0]?.value !== "defense");
const split = (r: PlaybookPlay) => splitCall(r.name, r.facets.formation?.[0]?.value ?? null);

/** What the team's offense has, for the model to choose from and the cleaner to check against. */
export function contextFrom(rows: PlaybookPlay[]): SystemContext {
  const plays = offense(rows);
  const values = {} as SystemContext["values"];
  for (const tag of GROUP_BY) {
    const seen = new Map<string, string>();
    for (const r of plays) for (const v of r.facets[tag] ?? []) if (!seen.has(v.value)) seen.set(v.value, v.label);
    values[tag as GroupBy] = [...seen.entries()].slice(0, 60).map(([value, label]) => ({ value, label }));
  }
  const uniq = (list: string[]) => [...new Set(list.filter(Boolean))];
  return {
    values,
    formations: uniq(plays.map((r) => split(r).formation)).slice(0, 60),
    playWords: uniq(plays.map((r) => split(r).play)).slice(0, 120),
    sample: plays.slice(0, 40).map((r) => r.name),
  };
}

export interface SystemProposal {
  setup: SystemSetup;
  /** the setup on the coach's own plays: what he would say for each */
  examples: Array<{ name: string; said: string | null }>;
  /** each sheet section with the plays of his playbook that would fill it */
  sections: Array<{ name: string; fills: boolean; rule: string | null; n: number; plays: string[] }>;
}

const seeded = (seed: number) => () => {
  seed = (seed * 1664525 + 1013904223) >>> 0;
  return seed / 4294967296;
};

/** The band as it would be with a setup applied. */
const bandWith = (band: Band, setup: SystemSetup): Band => BandSchema.parse({ ...band, ...setup.band, calling: { ...band.calling, ...setup.calling } });

function preview(setup: SystemSetup, rows: PlaybookPlay[], band: Band, numbers: Record<string, string>): Pick<SystemProposal, "examples" | "sections"> {
  const plays = offense(rows);
  const next = bandWith(band, setup);
  // a spread of plays: one per formation first, so the examples differ
  const seen = new Set<string>();
  const firsts = plays.filter((r) => {
    const f = split(r).formation;
    return seen.has(f) ? false : (seen.add(f), true);
  });
  const shown = [...firsts, ...plays.filter((r) => !firsts.includes(r))].slice(0, 6);
  const taken = new Set(Object.values(numbers));
  let n = 0;
  const made = new Map<string, string>();
  const examples = shown.map((r, i) => {
    const s = split(r);
    const key = callKey(r.id, s.play, setup.team.numbersBy);
    // a play with no number yet gets the next free one, as the wristband page will give it
    let number = numbers[key] ?? made.get(key);
    if (!number) {
      do n++;
      while (taken.has(String(n)));
      number = String(n);
      made.set(key, number);
    }
    const parts = sayCall({ formation: s.formation, play: s.play, number, ...callExtras(r) }, next, seeded(i + 7), { allNumbers: [...taken, ...made.values()], card: "A" });
    return { name: r.name, said: parts ? saidText(parts) : null };
  });
  // rules read in the coach's words ("Play type: Run"), not Reps' keys
  const labels = Object.fromEntries(GROUP_BY.map((g) => [g, Object.fromEntries(plays.flatMap((r) => (r.facets[g] ?? []).map((v) => [v.value, v.label])))]));
  const sections = setup.sheet.map((s) => {
    const fit = s.rule ? plays.filter((r) => fitsRule(r.facets, s.rule!)) : [];
    return { name: s.name, fills: Boolean(s.rule), rule: s.rule ? ruleText(s.rule, labels) : null, n: fit.length, plays: fit.slice(0, 4).map((r) => r.name) };
  });
  return { examples, sections };
}

const describe = (text: unknown) => {
  const d = String(text ?? "")
    .replace(/\r/g, "")
    .trim()
    .slice(0, 4000);
  if (d.length < 20) throw new Error("Say a little more about how you call plays and lay out your sheet.");
  return d;
};

/** The coach's description turned into a setup he can look at. Nothing is saved. */
export async function proposeSystem(teamId: string, description: string, bandId: string | null, model: SystemModel = askSystem, database: Db = db): Promise<SystemProposal> {
  const text = describe(description);
  const [rows, w] = await Promise.all([playbookPlays(teamId, database), getWristband(teamId, database)]);
  if (!offense(rows).length) throw new Error("Add plays to your playbook first, so Reps can set this up on your own plays.");
  const band = bandOf(w, bandId);
  const ctx = contextFrom(rows);
  const draft = await withAi(teamId, "calling", () => model(text, ctx));
  const setup = cleanDraft(SystemDraftSchema.parse(draft), ctx, band);
  return { setup, ...preview(setup, rows, band, w.numbers) };
}

/** Save a setup the coach looked at: the band's calling and look, the team's numbering, and the sheet layout. */
export async function applySystem(teamId: string, bandId: string, rawSetup: unknown, description: string, database: Db = db): Promise<CallSystem> {
  const text = describe(description);
  const setup = parseSetup(rawSetup);
  const w = await getWristband(teamId, database);
  const band = w.bands.find((b) => b.id === bandId);
  if (!band) throw new Error("That band setup is gone.");
  await saveBand(teamId, band.id, { ...setup.band, calling: { ...band.calling, ...setup.calling } }, database);
  await saveTeamCalling(teamId, setup.team, database);
  const saved = CallSystemSchema.parse({ description: text, summary: setup.summary, sheet: setup.sheet, cannot: setup.cannot, savedAt: new Date().toISOString() });
  await database.update(teams).set({ callSystem: saved }).where(eq(teams.id, teamId));
  return saved;
}

export async function getCallSystem(teamId: string, database: Db = db): Promise<CallSystem | null> {
  const [t] = await database.select({ c: teams.callSystem }).from(teams).where(eq(teams.id, teamId));
  const r = CallSystemSchema.safeParse(t?.c);
  return r.success ? r.data : null;
}
