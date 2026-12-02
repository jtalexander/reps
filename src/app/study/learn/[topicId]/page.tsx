import Link from "next/link";
import { and, eq } from "drizzle-orm";
import { notFound } from "next/navigation";
import { db } from "@/db";
import { topics } from "@/db/teach-schema";
import { POSITION_GROUPS } from "@/domain/positions";
import { requirePlayer } from "@/server/player-session";
import { pageRefs } from "@/teach/page-images";
import { approvedFor, practiceSet } from "@/teach/service";
import { audienceOf } from "@/teach/types";
import { playsByConcept } from "@/library/concept-plays";
import { TeachMediaView } from "@/components/teach-media-view";
import { listTeachMedia } from "@/server/teach-media";
import { LearnFlow } from "./learn-flow";
import { Usage } from "../../usage";

export const metadata = { title: "Learn" };

export default async function Learn({ params }: PageProps<"/study/learn/[topicId]">) {
  const { topicId } = await params;
  const me = await requirePlayer();
  if (!/^[0-9a-f-]{36}$/i.test(topicId)) notFound();
  const [topic] = await db.select().from(topics).where(and(eq(topics.teamId, me.team.id), eq(topics.id, topicId)));
  if (!topic) notFound();
  const group = audienceOf(me.position, POSITION_GROUPS);
  const { lessons } = await approvedFor(me.team.id, group);
  const mine = lessons.filter((l) => l.topicId === topicId).sort((a, b) => (a.audience === "ALL" ? -1 : 1) - (b.audience === "ALL" ? -1 : 1));
  const shown = await listTeachMedia(me.team.id, { purpose: "concept", topicId });
  const check = await practiceSet(me.team.id, me.player.id, group, 4, topicId);
  const ours = await playsByConcept(
    me.team.id,
    mine.map((l) => l.conceptKey ?? ""),
  );
  return (
    <main className="mx-auto flex w-full max-w-md flex-1 lg:max-w-3xl lg:px-8 flex-col gap-4 px-4 py-5">
      <Usage kind="lesson" refId={topicId} />
      <Link href="/study" className="text-sm text-muted underline">
        Back
      </Link>
      <h1 className="text-4xl">{topic.name}</h1>
      {shown.map(({ item }) => (
        <figure key={item.id} className="card flex flex-col gap-2 p-3">
          <TeachMediaView id={item.id} kind={item.kind} title={item.title} />
          <figcaption className="text-sm">
            <b>{item.title}</b>
            {item.caption && <span className="block text-muted">{item.caption}</span>}
          </figcaption>
        </figure>
      ))}
      <LearnFlow
        lessons={mine.map((l) => ({ id: l.id, title: l.title, body: l.body, audience: l.audience, sourcePages: l.sourcePages, diagram: l.diagram, plays: l.conceptKey ? (ours[l.conceptKey] ?? []) : undefined }))}
        check={check}
        pages={await pageRefs(me.team.id)}
      />
      <Link href={`/study/messages?about=topic:${topicId}`} className="text-sm text-muted underline">
        Ask a coach about {topic.name}
      </Link>
    </main>
  );
}
