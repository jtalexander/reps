import Link from "next/link";
import { aboutChoices, GROUP_LABEL, messagingOn, playerThreads, TO_LABEL, whoAnswers } from "@/server/messages";
import { requirePlayer } from "@/server/player-session";
import { Usage } from "../usage";
import { AskForm } from "./forms";

export const metadata = { title: "Messages" };

const when = (d: Date) => d.toLocaleDateString("en-US", { month: "short", day: "numeric" });

/** A player's messages: his position group's thread, his questions to coaches, and a way to ask a new one. */
export default async function Messages({ searchParams }: PageProps<"/study/messages">) {
  const { about } = await searchParams;
  const me = await requirePlayer();
  if (!(await messagingOn(me.team.id))) {
    return (
      <main className="mx-auto flex w-full max-w-md flex-1 lg:max-w-3xl lg:px-8 flex-col gap-4 px-4 py-6">
        <Link href="/study" className="text-sm text-muted underline">
          Study
        </Link>
        <h1 className="text-4xl">Messages</h1>
        <p className="card p-4 text-sm text-muted">Your coaches have messages turned off. Ask them in person.</p>
      </main>
    );
  }
  const [threads, choices, who] = await Promise.all([playerThreads(me.team.id, me.player), aboutChoices(me.team.id), whoAnswers(me.team.id, me.player)]);
  const groups = threads.filter((t) => t.thread.kind === "position");
  const questions = threads.filter((t) => t.thread.kind === "question" && t.mine);
  const fromTeammates = threads.filter((t) => t.thread.kind === "question" && !t.mine);
  const start = typeof about === "string" && /^(topic|play):[0-9a-f-]{36}$/i.test(about) ? about : undefined;
  return (
    <main className="mx-auto flex w-full max-w-md flex-1 lg:max-w-3xl lg:px-8 flex-col gap-5 px-4 py-6">
      <Usage kind="messages" />
      <header className="flex flex-wrap items-end justify-between gap-3">
        <h1 className="text-4xl">Messages</h1>
        {/* the form is at the bottom, under the threads: this takes a player straight to it */}
        <a href="#ask" className="btn btn-primary min-h-10 px-4 text-sm">
          Ask a coach
        </a>
      </header>

      {groups.length > 0 && (
        <section className="flex flex-col gap-2">
          <h2 className="text-2xl">Your position group</h2>
          {groups.map(({ thread, unread }) => (
            <Link key={thread.id} href={`/study/messages/${thread.id}`} className="card flex items-center justify-between gap-2 p-3 hover:border-brand">
              <span className="text-lg">{GROUP_LABEL[thread.positionGroup] ?? thread.positionGroup}</span>
              {unread > 0 && <span className="rounded bg-brand px-2 py-0.5 text-xs font-bold text-brand-ink">{unread} new</span>}
            </Link>
          ))}
        </section>
      )}

      <section className="flex flex-col gap-2">
        <h2 className="text-2xl">Your questions</h2>
        {questions.length === 0 && <p className="text-sm text-muted">You haven&rsquo;t asked anything yet.</p>}
        {questions.map(({ thread, unread }) => (
          <Link key={thread.id} href={`/study/messages/${thread.id}`} className="card flex flex-col gap-1 p-3 hover:border-brand">
            <span className="flex items-center justify-between gap-2">
              <span className="text-lg">{thread.subject}</span>
              {unread > 0 && <span className="rounded bg-brand px-2 py-0.5 text-xs font-bold text-brand-ink">{unread} new</span>}
            </span>
            <span className="text-xs text-muted">
              To: {thread.toRole ? TO_LABEL[thread.toRole] : "Coaches"} · {thread.status === "answered" ? "Answered" : "Waiting for an answer"} · {when(thread.lastMessageAt)}
              {thread.shared ? " · Shared with your team" : ""}
            </span>
          </Link>
        ))}
      </section>

      {fromTeammates.length > 0 && (
        <section className="flex flex-col gap-2">
          <h2 className="text-2xl">Questions teammates shared</h2>
          <p className="text-sm text-muted">Questions other players asked and chose to share, with the coaches&rsquo; answers.</p>
          {fromTeammates.map(({ thread }) => (
            <Link key={thread.id} href={`/study/messages/${thread.id}`} className="card flex flex-col gap-1 p-3 hover:border-brand">
              <span className="text-lg">{thread.subject}</span>
              <span className="text-xs text-muted">
                {thread.status === "answered" ? "Answered" : "Waiting for an answer"} · {when(thread.lastMessageAt)}
              </span>
            </Link>
          ))}
        </section>
      )}

      <section id="ask" className="card flex scroll-mt-4 flex-col gap-3 border-brand p-4">
        <h2 className="text-2xl">Ask a coach</h2>
        <AskForm who={who} topics={choices.topics} plays={choices.plays} about={start} />
      </section>
    </main>
  );
}
