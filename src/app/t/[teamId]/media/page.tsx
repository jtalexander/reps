import { asc, eq } from "drizzle-orm";
import { TeachMediaView } from "@/components/teach-media-view";
import { db } from "@/db";
import { topics } from "@/db/teach-schema";
import { listTeachMedia } from "@/server/teach-media";
import { getAccess } from "@/shared/access/server";
import { MediaUpload, RemoveMedia } from "./media-client";

export const metadata = { title: "Pictures and video" };

/** Pictures and short videos that teach: signals for play calls, and concepts shown with their topic's lessons. */
export default async function Media({ params }: PageProps<"/t/[teamId]/media">) {
  const { teamId } = await params;
  const access = await getAccess(teamId);
  const canEdit = access.can("playbook.edit");
  const [items, topicRows] = await Promise.all([listTeachMedia(teamId), db.select({ id: topics.id, name: topics.name }).from(topics).where(eq(topics.teamId, teamId)).orderBy(asc(topics.name))]);
  const signals = items.filter((m) => m.item.purpose === "signal");
  const concepts = items.filter((m) => m.item.purpose === "concept");
  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-4xl">Pictures and video</h1>
        <p className="max-w-prose text-sm text-muted">Show it instead of describing it. Signals appear on players&rsquo; Signals page. A concept&rsquo;s pictures and videos appear at the top of its topic&rsquo;s lesson.</p>
      </div>
      {canEdit && (
        <section className="card flex flex-col gap-3 p-4">
          <h2 className="text-2xl">Add a picture or video</h2>
          <MediaUpload teamId={teamId} topics={topicRows} />
        </section>
      )}
      {(
        [
          ["Signals", signals, "No signals yet."],
          ["Concepts", concepts, "No concept pictures or videos yet."],
        ] as const
      ).map(([heading, rows, none]) => (
        <section key={heading} className="flex flex-col gap-3">
          <h2 className="text-2xl">{heading}</h2>
          {rows.length === 0 && <p className="card p-4 text-sm text-muted">{none}</p>}
          <ul className="grid gap-3 sm:grid-cols-2">
            {rows.map(({ item, topic }) => (
              <li key={item.id} className="card flex flex-col gap-2 p-3">
                <TeachMediaView id={item.id} kind={item.kind} title={item.title} />
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-lg">{item.title}</span>
                  {canEdit && <RemoveMedia teamId={teamId} id={item.id} title={item.title} />}
                </div>
                <span className="text-sm text-muted">{item.purpose === "signal" ? `Means: ${item.caption}` : [topic, item.caption].filter(Boolean).join(" · ")}</span>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
