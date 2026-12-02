import Link from "next/link";
import { TeachMediaView } from "@/components/teach-media-view";
import { requirePlayer } from "@/server/player-session";
import { listTeachMedia } from "@/server/teach-media";
import { Usage } from "../usage";

export const metadata = { title: "Signals" };

/** The team's signals, shown: each picture or clip with the call it means. */
export default async function Signals() {
  const me = await requirePlayer();
  const rows = await listTeachMedia(me.team.id, { purpose: "signal" });
  return (
    <main className="mx-auto flex w-full max-w-md flex-1 lg:max-w-3xl lg:px-8 flex-col gap-5 px-4 py-6">
      <Usage kind="media" />
      <header>
        <Link href="/study" className="text-sm text-muted underline">
          Study
        </Link>
        <h1 className="mt-1 text-4xl">Signals</h1>
        <p className="text-sm text-muted">What your coach signals, and what each one means.</p>
      </header>
      {rows.length === 0 && <p className="card p-4 text-sm text-muted">Your coach hasn&rsquo;t added signals yet.</p>}
      <div className="grid gap-3 lg:grid-cols-2">
        {rows.map(({ item }) => (
          <article key={item.id} className="card flex flex-col gap-2 p-3">
            <TeachMediaView id={item.id} kind={item.kind} title={item.title} />
            <h2 className="text-2xl">{item.caption}</h2>
            <p className="text-sm text-muted">{item.title}</p>
          </article>
        ))}
      </div>
    </main>
  );
}
