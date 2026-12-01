import Link from "next/link";
import { notFound } from "next/navigation";
import { GROUP_LABEL, threadForCoach, TO_LABEL } from "@/server/messages";
import { getAccess } from "@/shared/access/server";
import { CoachReply, RemoveMessage, ShareSwitch, StatusButton } from "../client";

export const metadata = { title: "Messages" };

const when = (d: Date) => d.toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

/** One thread, as the staff sees it: everything, including messages hidden from players. */
export default async function CoachThread({ params }: PageProps<"/t/[teamId]/messages/[threadId]">) {
  const { teamId, threadId } = await params;
  const access = await getAccess(teamId);
  if (!access.can("messages.reply")) notFound();
  const data = await threadForCoach(teamId, { id: access.user.id, name: access.user.name, role: access.role }, threadId);
  if (!data) notFound();
  const { thread, asker, messages } = data;
  const group = thread.kind === "position";
  const about = thread.aboutKind === "topic" && thread.aboutId ? `/t/${teamId}/teach/topic/${thread.aboutId}` : thread.aboutKind === "play" && thread.aboutId ? `/t/${teamId}/plays/${thread.aboutId}` : null;
  return (
    <div className="flex max-w-2xl flex-col gap-4">
      <div>
        <Link href={`/t/${teamId}/messages`} className="text-sm text-muted underline">
          Messages
        </Link>
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h1 className="text-4xl">{group ? (GROUP_LABEL[thread.positionGroup] ?? thread.positionGroup) : thread.subject}</h1>
          {!group && <StatusButton teamId={teamId} threadId={thread.id} status={thread.status} />}
        </div>
        <p className="text-sm text-muted">
          {group ? (
            "Every player in this group and every coach can read and write here."
          ) : (
            <>
              From {asker?.name ?? "a player"} {asker?.positions.join(" ")} · To: {thread.toRole ? TO_LABEL[thread.toRole] : ""}
              {thread.aboutLabel && (
                <>
                  {" · About "}
                  {about ? (
                    <Link href={about} className="underline">
                      {thread.aboutLabel}
                    </Link>
                  ) : (
                    thread.aboutLabel
                  )}
                </>
              )}
              {" · "}
              {thread.status === "answered" ? "Answered" : "Waiting for an answer"}
            </>
          )}
        </p>
      </div>
      {!group && <ShareSwitch teamId={teamId} threadId={thread.id} shared={thread.shared} />}
      {messages.length === 0 && <p className="card p-4 text-sm text-muted">Nothing here yet.</p>}
      <ol className="flex flex-col gap-2">
        {messages.map((m) => (
          <li key={m.id} className={`card flex flex-col gap-1 p-3 text-sm ${m.fromCoach ? "border-brand" : ""} ${m.removedAt ? "opacity-70" : ""}`}>
            <span className="flex flex-wrap justify-between gap-2 text-xs text-muted">
              <span>
                <b className="text-ink">{m.authorName}</b>
                {m.fromCoach ? " · Coach" : " · Player"}
              </span>
              <span className="flex items-center gap-3">
                <span className="tabular-nums">{when(m.createdAt)}</span>
                {!m.removedAt && access.can("team.manage") && <RemoveMessage teamId={teamId} messageId={m.id} />}
              </span>
            </span>
            <span className="whitespace-pre-wrap">{m.body}</span>
            {m.removedAt && <span className="text-xs text-bad">Hidden from players on {when(m.removedAt)}. Kept here for the record.</span>}
          </li>
        ))}
      </ol>
      <CoachReply teamId={teamId} threadId={thread.id} />
    </div>
  );
}
