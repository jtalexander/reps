"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { MAX_TEACH_VIDEO_BYTES, UPLOAD_CHUNK_BYTES } from "@/domain/limits";
import { safeCall } from "@/lib/safe-call";
import { deleteTeachMediaAction, finishTeachMediaAction, startTeachMediaAction, teachMediaPartAction } from "./actions";

const mb = (n: number) => `${(n / 1024 / 1024).toFixed(1)} MB`;
const LONG_SIDE = 1600;

/** Shrink a picture in the browser: phone photos are far bigger than a lesson needs, and school Wi-Fi is slow. */
async function shrink(file: File): Promise<Blob> {
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, LONG_SIDE / Math.max(bitmap.width, bitmap.height));
    if (scale === 1 && file.size < 1024 * 1024) return file;
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const out = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/jpeg", 0.85));
    return out ?? file;
  } catch {
    return file; // a picture the browser can't redraw goes up as it is; the server still checks it
  }
}

/** Where an upload belongs when it is added from a play or a topic instead of the Media page. */
export type MediaTarget = { kind: "play"; id: string; name: string } | { kind: "topic"; id: string; name: string };

/**
 * Upload a picture or short video and say what it teaches. On a play or a
 * topic, pass `target`: the upload belongs to it and nothing has to be picked.
 */
export function MediaUpload({ teamId, topics, target }: { teamId: string; topics: Array<{ id: string; name: string }>; target?: MediaTarget }) {
  const router = useRouter();
  const [purpose, setPurpose] = useState<"signal" | "concept">(target?.kind === "topic" ? "concept" : "signal");
  const [topicId, setTopicId] = useState(target?.kind === "topic" ? target.id : (topics[0]?.id ?? ""));
  const [title, setTitle] = useState("");
  // a play's signal means the play, unless the coach says otherwise
  const [caption, setCaption] = useState(target?.kind === "play" ? target.name : "");
  const [file, setFile] = useState<File | null>(null);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [msg, setMsg] = useState<{ text: string; ok: boolean } | null>(null);

  const upload = async () => {
    if (!file) return;
    setMsg(null);
    const isVideo = file.type.startsWith("video");
    if (isVideo && file.size > MAX_TEACH_VIDEO_BYTES) return setMsg({ text: `That video is ${mb(file.size)}. The limit is ${mb(MAX_TEACH_VIDEO_BYTES)}; trim it to a short clip.`, ok: false });
    const body = isVideo ? file : await shrink(file);
    setProgress({ done: 0, total: body.size });
    const start = await safeCall(() => startTeachMediaAction(teamId, { title, caption, purpose, topicId: purpose === "concept" && target?.kind !== "play" ? topicId : null, playId: target?.kind === "play" ? target.id : null, contentType: body.type || file.type, bytes: body.size }), "Starting the upload");
    if (!start.ok) {
      setProgress(null);
      return setMsg({ text: start.error, ok: false });
    }
    for (let i = 0; i < start.parts; i++) {
      const fd = new FormData();
      fd.set("piece", body.slice(i * UPLOAD_CHUNK_BYTES, (i + 1) * UPLOAD_CHUNK_BYTES));
      // a dropped piece is tried again before giving up: school Wi-Fi drops
      let sent = await safeCall(() => teachMediaPartAction(teamId, start.id, i, fd), "Uploading");
      // (only a connection problem is retried; a file the server refused stays refused)
      for (let again = 0; !sent.ok && /^Uploading failed/.test(sent.error) && again < 2; again++) sent = await safeCall(() => teachMediaPartAction(teamId, start.id, i, fd), "Uploading");
      if (!sent.ok) {
        setProgress(null);
        return setMsg({ text: sent.error, ok: false });
      }
      setProgress({ done: Math.min(body.size, (i + 1) * UPLOAD_CHUNK_BYTES), total: body.size });
    }
    const done = await safeCall(() => finishTeachMediaAction(teamId, start.id), "Finishing the upload");
    setProgress(null);
    if (!done.ok) return setMsg({ text: done.error, ok: false });
    setMsg({ text: `Added "${title}".`, ok: true });
    setTitle("");
    setCaption(target?.kind === "play" ? target.name : "");
    setFile(null);
    router.refresh();
  };

  const busy = progress !== null;
  return (
    <div className="flex flex-col gap-3 text-sm">
      <div className="grid gap-3 sm:grid-cols-2">
        {target?.kind === "topic" ? (
          <p className="self-end text-muted">
            Goes at the top of the lesson for <b className="text-ink">{target.name}</b>.
          </p>
        ) : (
          <label className="flex flex-col gap-1">
            <span className="text-muted">It is</span>
            <select className="input" value={purpose} onChange={(e) => setPurpose(e.target.value as "signal" | "concept")}>
              <option value="signal">{target ? "The signal for this play" : "A signal for a play call"}</option>
              {target ? (
                <option value="concept">A picture or video of how to run it</option>
              ) : (
                <option value="concept" disabled={topics.length === 0}>
                  A concept (goes with a topic){topics.length === 0 ? ": no topics yet" : ""}
                </option>
              )}
            </select>
          </label>
        )}
        {target && purpose === "concept" ? null : purpose === "concept" ? (
          <label className="flex flex-col gap-1">
            <span className="text-muted">Topic</span>
            <select className="input" value={topicId} onChange={(e) => setTopicId(e.target.value)}>
              {topics.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </label>
        ) : (
          <label className="flex flex-col gap-1">
            <span className="text-muted">What the signal means</span>
            <input className="input" value={caption} placeholder="TRIPS RIGHT" onChange={(e) => setCaption(e.target.value)} />
          </label>
        )}
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="flex flex-col gap-1">
          <span className="text-muted">Name</span>
          <input className="input" value={title} placeholder={purpose === "signal" ? "Trips signal" : target?.kind === "play" ? "How we run it" : "Smash against Cover 2"} onChange={(e) => setTitle(e.target.value)} />
        </label>
        {purpose === "concept" && (
          <label className="flex flex-col gap-1">
            <span className="text-muted">A line of explanation (optional)</span>
            <input className="input" value={caption} onChange={(e) => setCaption(e.target.value)} />
          </label>
        )}
      </div>
      <label className="flex flex-col gap-1">
        <span className="text-muted">Picture or short video</span>
        <input type="file" accept="image/jpeg,image/png,image/webp,video/mp4,video/webm,video/quicktime" className="input" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
      </label>
      <div className="flex flex-wrap items-center gap-3">
        <button className="btn btn-primary min-h-9 px-4 text-sm" disabled={busy || !file || !title.trim() || (purpose === "signal" && !caption.trim())} onClick={upload}>
          {busy ? "Uploading…" : "Add it"}
        </button>
        {progress && (
          <span className="tabular-nums text-muted" role="status">
            {mb(progress.done)} of {mb(progress.total)}
          </span>
        )}
        {msg && (
          <span role="status" className={msg.ok ? "text-ok" : "text-bad"}>
            {msg.text}
          </span>
        )}
      </div>
      <p className="text-muted">Pictures are made smaller before they go up. Videos up to {mb(MAX_TEACH_VIDEO_BYTES)}: a signal or one rep, not a whole practice. Only your coaches and your players can see them.</p>
    </div>
  );
}

export function RemoveMedia({ teamId, id, title }: { teamId: string; id: string; title: string }) {
  const router = useRouter();
  return (
    <button
      className="text-sm text-muted underline"
      onClick={async () => {
        if (!window.confirm(`Remove "${title}"? Players will stop seeing it.`)) return;
        const r = await safeCall(() => deleteTeachMediaAction(teamId, id), "Removing");
        if (r.ok) router.refresh();
        else window.alert(r.error);
      }}
    >
      Remove
    </button>
  );
}
