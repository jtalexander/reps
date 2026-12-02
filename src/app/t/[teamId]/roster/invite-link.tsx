"use client";
import { useState, useSyncExternalStore } from "react";

const never = () => () => {};

/** A player's invite link: copy it, or share it straight to a text or email on a phone. */
export function InviteLink({ url, name, team }: { url: string; name: string; team: string }) {
  const [copied, setCopied] = useState(false);
  // false on the server, the phone's answer in the browser
  const canShare = useSyncExternalStore(never, () => "share" in navigator, () => false);
  const message = `${name}, here's your link to join ${team} on RepWon. It's just for you and works once:`;

  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  }

  return (
    <span className="flex flex-wrap items-center gap-2">
      <span className="max-w-full font-mono text-xs break-all select-all">{url}</span>
      <button type="button" className="btn btn-ghost text-sm" onClick={copy}>
        {copied ? "Copied" : "Copy link"}
      </button>
      {canShare && (
        <button type="button" className="btn btn-ghost text-sm" onClick={() => void navigator.share({ title: `Join ${team}`, text: message, url }).catch(() => {})}>
          Share
        </button>
      )}
    </span>
  );
}
