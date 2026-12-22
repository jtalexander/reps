"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { safeCall } from "@/lib/safe-call";
import { setPlayKindAction } from "../../actions";

/**
 * What this drawing is: a play, or a formation drawing (a lineup with no
 * jobs). Formations are kept out of the plays and sit on the Formations page;
 * the coach can move a drawing either way.
 */
export function KindSwitch({ teamId, playId, kind }: { teamId: string; playId: string; kind: "play" | "formation" }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const set = async (to: "play" | "formation") => {
    setBusy(true);
    setErr(null);
    const r = await safeCall(() => setPlayKindAction(teamId, playId, to), "Changing it");
    setBusy(false);
    if (!r.ok) return setErr(r.error);
    if (to === "formation") return router.push(`/t/${teamId}/plays/formations`);
    router.refresh();
  };
  if (kind === "formation")
    return (
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg bg-warn-bg px-3 py-2 text-sm text-warn">
        <span>
          <b>This is a formation drawing, not a play.</b> It is kept out of your plays.
        </span>
        <Link href={`/t/${teamId}/plays/formations`} className="font-semibold underline">
          Formations
        </Link>
        <button className="font-semibold underline" disabled={busy} onClick={() => set("play")}>
          {busy ? "Moving…" : "It's a play"}
        </button>
        {err && <span>{err}</span>}
      </div>
    );
  return (
    <div className="flex flex-wrap items-center gap-3 text-sm text-muted">
      <button className="underline" disabled={busy} onClick={() => set("formation")}>
        {busy ? "Moving…" : "This is a formation, not a play"}
      </button>
      {err && <span className="text-warn">{err}</span>}
    </div>
  );
}
