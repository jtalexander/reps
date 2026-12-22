"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import type { CallSystem } from "@/domain/call-system";
import { CALL_PART_LABEL } from "@/domain/wristband";
import { safeCall } from "@/lib/safe-call";
import type { SystemProposal } from "@/server/call-system";
import { applySystemAction, proposeSystemAction } from "./actions";

const EXAMPLE =
  "We call the formation by name, then a number the players look up on their wristband. The same number is the same play from any formation. No dummy words. My call sheet has runs first, then passes, then a section for each coverage we expect, and I add my own sections for 3rd and short and the red zone.";

const STYLE = { list: "A numbered list", grid: "A grid: a row word and a column number", cards: "Cards A, B and C that rotate" };

/** Describe it, look at what Reps set up, then save it or say it another way. */
export function DescribeSystem(props: { teamId: string; canEdit: boolean; off: string | null; saved: CallSystem | null; bands: Array<{ id: string; name: string }>; startBand: string; planId: string | null }) {
  const { teamId, saved } = props;
  const router = useRouter();
  const [text, setText] = useState(saved?.description ?? "");
  const [band, setBand] = useState(props.startBand);
  const [busy, setBusy] = useState<"" | "read" | "save">("");
  const [proposal, setProposal] = useState<SystemProposal | null>(null);
  const [msg, setMsg] = useState<{ text: string; ok: boolean } | null>(null);

  const read = async () => {
    setBusy("read");
    setMsg(null);
    const r = await safeCall(() => proposeSystemAction(teamId, text, band), "Setting it up");
    setBusy("");
    if (!r.ok) return setMsg({ text: r.error, ok: false });
    setProposal(r.proposal);
  };
  const save = async () => {
    if (!proposal) return;
    setBusy("save");
    const r = await safeCall(() => applySystemAction(teamId, band, proposal.setup, text), "Saving");
    setBusy("");
    if (!r.ok) return setMsg({ text: r.error, ok: false });
    setProposal(null);
    setMsg({ text: "Saved. Your wristband calls plays this way now, and your play sheets can start from this layout.", ok: true });
    router.refresh();
  };

  const s = proposal?.setup;
  const said = s ? (s.calling.recipe.length ? s.calling.recipe : s.calling.formation === "none" ? (["play"] as const) : (["formation", "play"] as const)) : [];

  return (
    <div className="flex flex-col gap-4 pb-10">
      <section className="card flex flex-col gap-3 p-4">
        <label className="flex flex-col gap-1">
          <span className="font-semibold">How do you call plays, lay out your call sheet and use your wristband?</span>
          <textarea className="input min-h-40 text-base" value={text} maxLength={4000} disabled={!props.canEdit || busy !== ""} onChange={(e) => setText(e.target.value)} placeholder={EXAMPLE} />
        </label>
        <p className="text-xs text-muted">
          Worth saying: what you say for a call and in what order, whether players look a number up or you say the play&apos;s name, any code, dummy or live words, your hand signals, and the sections of your call sheet in order.
        </p>
        <div className="flex flex-wrap items-center gap-3">
          {props.bands.length > 1 && (
            <label className="flex items-center gap-2 text-sm">
              Set up this band
              <select className="input w-auto py-1" value={band} disabled={busy !== ""} onChange={(e) => (setBand(e.target.value), setProposal(null))}>
                {props.bands.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <button className="btn btn-primary" disabled={!props.canEdit || Boolean(props.off) || busy !== "" || text.trim().length < 20} onClick={read}>
            {busy === "read" ? "Reading it… (up to a minute)" : proposal ? "Read it again" : "Set it up"}
          </button>
          {!text.trim() && props.canEdit && (
            <button className="text-sm underline" onClick={() => setText(EXAMPLE)}>
              Start from an example
            </button>
          )}
          {msg && (
            <span className={`text-sm ${msg.ok ? "text-ok" : "text-bad"}`} aria-live="polite">
              {msg.text}
            </span>
          )}
        </div>
        {props.off && <p className="bg-warn-bg px-3 py-2 text-sm text-warn">{props.off}</p>}
        {!props.canEdit && <p className="text-sm text-muted">Your role can look at this but not change it.</p>}
      </section>

      {proposal && s && (
        <section className="card flex flex-col gap-4 border-brand p-4">
          <div>
            <h2 className="text-2xl">Here&apos;s what Reps set up</h2>
            <p className="text-sm">{s.summary}</p>
            <p className="text-xs text-muted">Nothing is saved yet.</p>
          </div>

          {s.cannot.length > 0 && (
            <div className="bg-warn-bg px-3 py-2 text-sm text-warn">
              <b>Reps couldn&apos;t set up {s.cannot.length === 1 ? "one thing" : `${s.cannot.length} things`} you asked for:</b>
              <ul className="list-disc pl-5">
                {s.cannot.map((c) => (
                  <li key={c}>{c}</li>
                ))}
              </ul>
            </div>
          )}

          <div className="grid gap-4 lg:grid-cols-2">
            <div className="flex flex-col gap-2">
              <h3 className="font-semibold">What you&apos;d say, on your plays</h3>
              <ul className="flex flex-col">
                {proposal.examples.map((e) => (
                  <li key={e.name} className="flex flex-wrap items-baseline justify-between gap-2 border-t border-line py-1.5">
                    <span className="text-sm text-muted">{e.name}</span>
                    <b className="font-display text-lg">{e.said ? `“${e.said}”` : "not on this band"}</b>
                  </li>
                ))}
              </ul>
              <p className="text-xs text-muted">
                In order: {said.map((p) => CALL_PART_LABEL[p].toLowerCase()).join(", then ")}.{" "}
                {s.calling.play === "number" ? `Numbers are ${s.team.numbersBy === "concept" ? "one per concept, the same from any formation" : "one per play"}.` : "The play is said by its own word, so no number is looked up."} A part a play doesn&apos;t
                have isn&apos;t said.
              </p>
              <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
                <dt className="text-muted">Band</dt>
                <dd>
                  {STYLE[s.band.style]}
                  {s.band.style === "grid" ? ` (${s.band.gridRows.join(", ")})` : ""}, {s.band.qbDrawings ? "with drawings" : "words only"}
                </dd>
                {s.calling.formation === "code" && (
                  <>
                    <dt className="text-muted">Code words</dt>
                    <dd>
                      {Object.entries(s.calling.codeWords)
                        .map(([f, w]) => `${f} = ${w.join(" / ")}`)
                        .join(" · ")}
                    </dd>
                  </>
                )}
                {s.calling.dummies > 0 && s.calling.dummyWords.length > 0 && (
                  <>
                    <dt className="text-muted">Dummy words</dt>
                    <dd>
                      {s.calling.dummies} on the end, from {s.calling.dummyWords.join(", ")}
                    </dd>
                  </>
                )}
                {s.calling.live.length > 0 && (
                  <>
                    <dt className="text-muted">Live words</dt>
                    <dd>
                      {s.calling.live.join(", ")}
                      {s.calling.dead.length ? ` (dead: ${s.calling.dead.join(", ")})` : ""}
                    </dd>
                  </>
                )}
                {Object.keys(s.calling.signals).length > 0 && (
                  <>
                    <dt className="text-muted">Signals</dt>
                    <dd>{Object.keys(s.calling.signals).length} written down from what you said</dd>
                  </>
                )}
              </dl>
            </div>

            <div className="flex flex-col gap-2">
              <h3 className="font-semibold">Your play sheet&apos;s layout</h3>
              {proposal.sections.length === 0 ? (
                <p className="text-sm text-muted">You didn&apos;t describe a call sheet, so its layout is left as it is.</p>
              ) : (
                <ol className="flex flex-col">
                  {proposal.sections.map((sec, i) => (
                    <li key={sec.name} className="border-t border-line py-1.5">
                      <div className="flex items-baseline justify-between gap-2">
                        <b>
                          {i + 1}. {sec.name}
                        </b>
                        <span className="text-xs text-muted">{sec.fills ? `${sec.n} of your plays fit` : "you fill this one"}</span>
                      </div>
                      {sec.rule && <div className="text-xs text-muted">Fills itself: {sec.rule}</div>}
                      {sec.plays.length > 0 && (
                        <div className="truncate text-xs text-muted">
                          {sec.plays.join(", ")}
                          {sec.n > sec.plays.length ? "…" : ""}
                        </div>
                      )}
                    </li>
                  ))}
                </ol>
              )}
              <p className="text-xs text-muted">Each game plan&apos;s sheet can start from this layout. You can still rename, reorder and add sections on any sheet.</p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 border-t border-line pt-3">
            <button className="btn btn-primary" disabled={busy !== ""} onClick={save}>
              {busy === "save" ? "Saving…" : "Use this setup"}
            </button>
            <button className="text-sm underline" disabled={busy !== ""} onClick={() => setProposal(null)}>
              Not right: I&apos;ll describe it differently
            </button>
            <span className="text-xs text-muted">Using it changes how this band calls plays and what players are quizzed on when they learn calls.</span>
          </div>
        </section>
      )}

      {saved && !proposal && (
        <section className="card flex flex-col gap-2 p-4">
          <h2 className="text-2xl">Set up now</h2>
          <p className="text-sm">{saved.summary}</p>
          {saved.sheet.length > 0 && (
            <p className="text-sm text-muted">
              Play sheet layout: {saved.sheet.map((x) => x.name).join(" · ")}
            </p>
          )}
          {saved.cannot.length > 0 && (
            <ul className="list-disc pl-5 text-sm text-warn">
              {saved.cannot.map((c) => (
                <li key={c}>{c}</li>
              ))}
            </ul>
          )}
          <div className="flex flex-wrap gap-4 text-sm font-semibold">
            <Link href={`/t/${teamId}/plays/wristband`} className="underline">
              Open the wristband
            </Link>
            {props.planId && (
              <Link href={`/t/${teamId}/gameplan/sheet?plan=${props.planId}`} className="underline">
                Back to the play sheet
              </Link>
            )}
          </div>
          <p className="text-xs text-muted">Saved {new Date(saved.savedAt).toLocaleDateString()}. Every setting can still be changed by hand on the wristband page.</p>
        </section>
      )}
    </div>
  );
}
