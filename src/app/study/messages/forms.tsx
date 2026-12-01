"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { safeCall } from "@/lib/safe-call";
import { askCoachAction, playerReplyAction } from "./actions";

const MAX = 1000;

export interface AskChoices {
  /** who each choice reaches, by name ("" when nobody has that job yet) */
  who: Record<"position_coach" | "coordinator" | "head_coach", string>;
  topics: Array<{ id: string; name: string }>;
  plays: Array<{ id: string; name: string }>;
  /** start with this picked: "topic:<id>" or "play:<id>" */
  about?: string;
}

/** Ask a coach: who it's for, what it's about, and the question. */
export function AskForm({ who, topics, plays, about = "general" }: AskChoices) {
  const router = useRouter();
  const [to, setTo] = useState<"position_coach" | "coordinator" | "head_coach">("position_coach");
  const [subject, setSubject] = useState(about);
  const [body, setBody] = useState("");
  const [shared, setShared] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const send = async () => {
    setBusy(true);
    setMsg(null);
    const [aboutKind, aboutId] = subject.includes(":") ? subject.split(":") : ["general", null];
    const r = await safeCall(() => askCoachAction({ to, aboutKind: aboutKind!, aboutId: aboutId ?? null, body, shared }), "Sending");
    setBusy(false);
    if (!r.ok) return setMsg(r.error);
    router.push(`/study/messages/${r.threadId}`);
  };
  return (
    <div className="flex flex-col gap-3 text-sm">
      <label className="flex flex-col gap-1">
        <span className="text-muted">Who it&rsquo;s for</span>
        <select className="input" value={to} onChange={(e) => setTo(e.target.value as typeof to)}>
          <option value="position_coach">My position coach{who.position_coach ? ` (${who.position_coach})` : ""}</option>
          {who.coordinator && <option value="coordinator">A coordinator ({who.coordinator})</option>}
          <option value="head_coach">The head coach{who.head_coach ? ` (${who.head_coach})` : ""}</option>
        </select>
      </label>
      <label className="flex flex-col gap-1">
        <span className="text-muted">What it&rsquo;s about</span>
        <select className="input" value={subject} onChange={(e) => setSubject(e.target.value)}>
          <option value="general">General</option>
          {topics.length > 0 && (
            <optgroup label="A topic">
              {topics.map((t) => (
                <option key={t.id} value={`topic:${t.id}`}>
                  {t.name}
                </option>
              ))}
            </optgroup>
          )}
          {plays.length > 0 && (
            <optgroup label="A play">
              {plays.map((p) => (
                <option key={p.id} value={`play:${p.id}`}>
                  {p.name}
                </option>
              ))}
            </optgroup>
          )}
        </select>
      </label>
      <label className="flex flex-col gap-1">
        <span className="text-muted">Your question</span>
        <textarea className="input min-h-28" maxLength={MAX} value={body} onChange={(e) => setBody(e.target.value)} />
      </label>
      <label className="flex items-start gap-3">
        <input type="checkbox" className="mt-0.5 size-5" checked={shared} onChange={(e) => setShared(e.target.checked)} />
        <span>
          <b>Let my teammates see this question and the answer</b>
          <span className="block text-muted">If you&rsquo;re wondering, someone else probably is too. They can read it; only you and the coaches can write in it.</span>
        </span>
      </label>
      <div className="flex flex-wrap items-center gap-3">
        <button className="btn btn-primary min-h-11 px-4" disabled={busy || !body.trim()} onClick={send}>
          Send
        </button>
        {msg && (
          <span role="status" className="text-bad">
            {msg}
          </span>
        )}
      </div>
      <p className="text-xs text-muted">It goes to the coach you pick and the head coach, so two coaches always see it. Other coaches on the staff can read it, but aren&rsquo;t sent it.</p>
    </div>
  );
}

/** Write back in a thread. */
export function ReplyForm({ threadId, placeholder }: { threadId: string; placeholder: string }) {
  const router = useRouter();
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const send = async () => {
    setBusy(true);
    setMsg(null);
    const r = await safeCall(() => playerReplyAction(threadId, body), "Sending");
    setBusy(false);
    if (!r.ok) return setMsg(r.error);
    setBody("");
    router.refresh();
  };
  return (
    <div className="flex flex-col gap-2 text-sm">
      <textarea className="input min-h-20" maxLength={MAX} placeholder={placeholder} aria-label="Your message" value={body} onChange={(e) => setBody(e.target.value)} />
      <div className="flex items-center gap-3">
        <button className="btn btn-primary min-h-11 px-4" disabled={busy || !body.trim()} onClick={send}>
          Send
        </button>
        {msg && (
          <span role="status" className="text-bad">
            {msg}
          </span>
        )}
      </div>
    </div>
  );
}
