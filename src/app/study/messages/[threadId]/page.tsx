import Link from "next/link";
import { notFound } from "next/navigation";
import { GROUP_LABEL, messagingOn, threadForPlayer, TO_LABEL } from "@/server/messages";
import { requirePlayer } from "@/server/player-session";
import { Usage } from "../../usage";
import { ReplyForm } from "../forms";

export const metadata = { title: "Messages" };

const when = (d: Date) => d.toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

/** One thread, as the player sees it. */
export default async function PlayerThread({ params }: PageProps<"/study/messages/[threadId]">) {
  const { threadId } = await params;
  const me = await requirePlayer();
  const data = await threadForPlayer(me.team.id, me.player, threadId);
  if (!data) notFound();
  const { thread, messages, canWrite } = data;
  const on = await messagingOn(me.team.id);
  const group = thread.kind === "position";
  return (
    <main className="mx-auto flex w-full max-w-md flex-1 lg:max-w-3xl lg:px-8 flex-col gap-4 px-4 py-6">
      <Usage kind="messages" refId={thread.id} />
      <header>
        <nav className="flex flex-wrap items-center justify-between gap-2">
          <Link href="/study/messages" className="btn btn-outline min-h-10 px-3 text-sm">
            ← All messages
          </Link>
          {on && (
            <Link href="/study/messages#ask" className="btn btn-primary min-h-10 px-3 text-sm">
              Ask another question
            </Link>
          )}
        </nav>
        <h1 className="mt-3 text-3xl">{group ? (GROUP_LABEL[thread.positionGroup] ?? thread.positionGroup) : thread.subject}</h1>
        <p className="text-xs text-muted">
          {group ? "Everyone in your position group and your coaches are here." : `To: ${thread.toRole ? TO_LABEL[thread.toRole] : "Coaches"}${thread.aboutLabel ? ` · About ${thread.aboutLabel}` : ""}`}
        </p>
      </header>
      {messages.length === 0 && <p className="card p-4 text-sm text-muted">Nothing here yet. Start it off.</p>}
      <ol className="flex flex-col gap-2">
        {messages.map((m) => (
          <li key={m.id} className={`card flex flex-col gap-1 p-3 text-sm ${m.fromCoach ? "border-brand" : ""}`}>
            <span className="flex justify-between gap-2 text-xs text-muted">
              <span>
                <b className="text-ink">{m.mine ? "You" : m.author}</b>
                {m.fromCoach && " · Coach"}
              </span>
              <span className="tabular-nums">{when(m.at)}</span>
            </span>
            {m.removed ? <span className="text-muted italic">Removed by a coach.</span> : <span className="whitespace-pre-wrap">{m.body}</span>}
          </li>
        ))}
      </ol>
      {!canWrite ? (
        <p className="card p-3 text-sm text-muted">
          A teammate shared this question so everyone can learn from it. You can read it; to follow up,{" "}
          <Link href={`/study/messages${thread.aboutKind !== "general" && thread.aboutId ? `?about=${thread.aboutKind}:${thread.aboutId}` : ""}`} className="underline">
            ask your own question
          </Link>
          .
        </p>
      ) : on ? (
        <ReplyForm threadId={thread.id} placeholder={group ? "Write to your group" : "Write back"} />
      ) : (
        <p className="text-sm text-muted">Your coaches have messages turned off.</p>
      )}
      <p className="text-xs text-muted">
        Your whole coaching staff can read this.{!group && thread.shared ? " This question is shared: your teammates can read it too." : ""}
      </p>
    </main>
  );
}
