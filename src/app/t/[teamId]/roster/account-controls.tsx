"use client";
import { useState, useTransition } from "react";
import { resetPlayerPasswordAction, unlinkAccountAction } from "../actions";

/** A roster spot's account, for the coach: who holds it, a new password, or take the account off the spot. */
export function AccountControls({ teamId, playerId, playerName, username }: { teamId: string; playerId: string; playerName: string; username: string }) {
  const [password, setPassword] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, start] = useTransition();
  return (
    <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-line pt-2 text-sm">
      <span className="text-muted">
        Account: <b className="font-mono text-ink">{username}</b>
      </span>
      <button
        type="button"
        disabled={busy}
        className="text-muted underline"
        onClick={() => {
          if (!confirm(`Give ${playerName} a new password? Their old one stops working and they're signed out everywhere.`)) return;
          start(async () => {
            const res = await resetPlayerPasswordAction(teamId, playerId);
            setPassword(res.password);
            setFailed(!res.password);
          });
        }}
      >
        New password
      </button>
      <button
        type="button"
        disabled={busy}
        className="text-muted underline"
        onClick={() => {
          if (!confirm(`Take this account off ${playerName}? Use this when the wrong player claimed the name. Their answers stay; the name can be claimed again.`)) return;
          start(() => unlinkAccountAction(teamId, playerId));
        }}
      >
        Not their account
      </button>
      {password && (
        <p className="w-full rounded-lg bg-ok-bg px-3 py-2 text-ok">
          New password for {playerName}: <b className="font-mono text-base select-all">{password}</b>. It&apos;s shown once, so read it to them now. They can change it to their own under My account.
        </p>
      )}
      {failed && <p className="w-full rounded-lg bg-bad-bg px-3 py-2 text-bad">That didn&apos;t work. Reload and try again.</p>}
    </div>
  );
}
