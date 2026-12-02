import Link from "next/link";
import { TeachMediaView } from "@/components/teach-media-view";
import { listTeachMedia } from "@/server/teach-media";
import { MediaUpload, RemoveMedia, type MediaTarget } from "./media-client";

/**
 * The pictures and videos that belong to one play or one topic, with the
 * upload right there: a signal or a how-to video is added where it is taught,
 * not on a separate page.
 */
export async function AttachedMedia({ teamId, target, canEdit }: { teamId: string; target: MediaTarget; canEdit: boolean }) {
  const rows = await listTeachMedia(teamId, target.kind === "play" ? { playId: target.id } : { topicId: target.id });
  const play = target.kind === "play";
  return (
    <section id="media" className="card flex flex-col gap-3 p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-2xl">{play ? "Signal and how-to video" : "Pictures and video"}</h2>
        <Link href={`/t/${teamId}/media`} className="text-sm text-muted underline">
          All pictures and video
        </Link>
      </div>
      <p className="text-sm text-muted">
        {play ? "Players see these with this play: the signal that calls it, and a picture or short clip of how it's run." : "Players see these at the top of this topic's lesson."}
      </p>
      {rows.length === 0 ? (
        <p className="text-sm text-muted">Nothing added yet.</p>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2">
          {rows.map(({ item }) => (
            <li key={item.id} className="flex flex-col gap-2 border border-line p-3">
              <TeachMediaView id={item.id} kind={item.kind} title={item.title} />
              <div className="flex items-baseline justify-between gap-2">
                <span className="font-semibold">{item.title}</span>
                {canEdit && <RemoveMedia teamId={teamId} id={item.id} title={item.title} />}
              </div>
              <span className="text-sm text-muted">{item.purpose === "signal" ? `Signal · means ${item.caption}` : item.caption || "How to run it"}</span>
            </li>
          ))}
        </ul>
      )}
      {canEdit && (
        <details className="border-t border-line pt-3" open={rows.length === 0}>
          <summary className="cursor-pointer font-semibold">Add a {play ? "signal or how-to video" : "picture or video"}</summary>
          <div className="mt-3">
            <MediaUpload teamId={teamId} topics={[]} target={target} />
          </div>
        </details>
      )}
    </section>
  );
}
