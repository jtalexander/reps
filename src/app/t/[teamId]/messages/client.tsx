"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { safeCall } from "@/lib/safe-call";
import { coachReplyAction, removeMessageAction, setEmailPrefAction, setMessagingAction, setMyGroupsAction, threadSharedAction, threadStatusAction } from "./actions";

type Run = () => Promise<{ ok: true } | { ok: false; error: string }>;
function useRun() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const run = async (fn: Run, after?: () => void) => {
    setBusy(true);
    setMsg(null);
    const r = await safeCall(fn, "Saving");
    setBusy(false);
    if (!r.ok) return setMsg(r.error);
    after?.();
    router.refresh();
  };
  return { busy, msg, run };
}

export function CoachReply({ teamId, threadId }: { teamId: string; threadId: string }) {
  const [body, setBody] = useState("");
  const { busy, msg, run } = useRun();
  return (
    <div className="flex flex-col gap-2 text-sm">
      <textarea className="input min-h-24" maxLength={1000} aria-label="Your answer" placeholder="Write back" value={body} onChange={(e) => setBody(e.target.value)} />
      <div className="flex items-center gap-3">
        <button className="btn btn-primary min-h-9 px-4 text-sm" disabled={busy || !body.trim()} onClick={() => run(() => coachReplyAction(teamId, threadId, body), () => setBody(""))}>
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

export function StatusButton({ teamId, threadId, status }: { teamId: string; threadId: string; status: "open" | "answered" }) {
  const { busy, run } = useRun();
  const next = status === "open" ? "answered" : "open";
  return (
    <button className="text-sm underline" disabled={busy} onClick={() => run(() => threadStatusAction(teamId, threadId, next))}>
      {status === "open" ? "Mark answered" : "Reopen"}
    </button>
  );
}

/** Whether a player's question is shared with the team: a coach can turn it off (or on) for any question. */
export function ShareSwitch({ teamId, threadId, shared }: { teamId: string; threadId: string; shared: boolean }) {
  const { busy, msg, run } = useRun();
  return (
    <span className="flex flex-wrap items-center gap-2 text-sm">
      <span className={shared ? "rounded bg-ok-bg px-2 py-1 text-ok" : "text-muted"}>{shared ? "Shared with the team: every player can read it" : "Only the player who asked can see it"}</span>
      <button className="underline" disabled={busy} onClick={() => run(() => threadSharedAction(teamId, threadId, !shared))}>
        {shared ? "Stop sharing" : "Share with the team"}
      </button>
      {msg && <span className="text-bad">{msg}</span>}
    </span>
  );
}

export function RemoveMessage({ teamId, messageId }: { teamId: string; messageId: string }) {
  const { busy, run } = useRun();
  return (
    <button
      className="text-xs text-muted underline"
      disabled={busy}
      onClick={() => {
        if (window.confirm("Hide this message from players? It stays in the record.")) void run(() => removeMessageAction(teamId, messageId));
      }}
    >
      Remove
    </button>
  );
}

export function MyGroups({ teamId, groups, mine }: { teamId: string; groups: Array<{ key: string; label: string }>; mine: string[] }) {
  const [picked, setPicked] = useState(mine);
  const { busy, msg, run } = useRun();
  const toggle = (k: string) => {
    const next = picked.includes(k) ? picked.filter((x) => x !== k) : [...picked, k];
    setPicked(next);
    void run(() => setMyGroupsAction(teamId, next));
  };
  return (
    <div className="flex flex-col gap-2 text-sm">
      <div className="flex flex-wrap gap-x-4 gap-y-2" role="group" aria-label="What you coach">
        {groups.map((g) => (
          <label key={g.key} className="flex items-center gap-2">
            <input type="checkbox" checked={picked.includes(g.key)} disabled={busy} onChange={() => toggle(g.key)} />
            {g.label}
          </label>
        ))}
      </div>
      {msg && (
        <span role="status" className="text-bad">
          {msg}
        </span>
      )}
    </div>
  );
}

export function MessagingSwitch({ teamId, on }: { teamId: string; on: boolean }) {
  const { busy, run } = useRun();
  return (
    <button
      className="btn btn-outline min-h-9 px-3 text-sm"
      disabled={busy}
      onClick={() => {
        if (on && !window.confirm("Turn messages off? Players won't be able to send anything. What has been sent stays.")) return;
        void run(() => setMessagingAction(teamId, !on));
      }}
    >
      {on ? "Turn messages off" : "Turn messages on"}
    </button>
  );
}

export function EmailMe({ teamId, on, address }: { teamId: string; on: boolean; address: string }) {
  const { busy, msg, run } = useRun();
  return (
    <label className="flex flex-wrap items-center gap-2 text-sm">
      <input
        type="checkbox"
        checked={on}
        disabled={busy}
        onChange={(e) => {
          const next = e.target.checked;
          void run(() => setEmailPrefAction(teamId, next));
        }}
      />
      Email me at {address} when a player writes to me
      {msg && (
        <span role="status" className="text-bad">
          {msg}
        </span>
      )}
    </label>
  );
}
