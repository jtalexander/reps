import Link from "next/link";
import { emailConfigured } from "@/lib/email";
import { coachInbox, COORDINATOR_PICKS, emailPref, GROUP_LABEL, GROUPS, messagingOn, PICK_LABEL, staffGroups, TO_LABEL } from "@/server/messages";
import { ROLE_LABEL, asRole } from "@/shared/access/permissions";
import { getAccess } from "@/shared/access/server";
import { EmailMe, MessagingSwitch, MyGroups } from "./client";

export const metadata = { title: "Messages" };

const when = (d: Date) => d.toLocaleDateString("en-US", { month: "short", day: "numeric" });

/** The staff's messages: players' questions and each position group's thread. Every coach who answers messages can read all of it. */
export default async function Messages({ params }: PageProps<"/t/[teamId]/messages">) {
  const { teamId } = await params;
  const access = await getAccess(teamId);
  if (!access.can("messages.reply")) {
    return (
      <div className="flex flex-col gap-4">
        <h1 className="text-4xl">Messages</h1>
        <p className="card p-4 text-sm text-muted">Your role on this team doesn&rsquo;t answer players&rsquo; messages. Ask your head coach.</p>
      </div>
    );
  }
  const me = { id: access.user.id, name: access.user.name, role: access.role };
  const [inbox, on, staff, wantsEmail] = await Promise.all([coachInbox(teamId, me), messagingOn(teamId), staffGroups(teamId), emailPref(teamId, me.id)]);
  const questions = inbox.filter((t) => t.thread.kind === "question");
  const open = questions.filter((t) => t.thread.status === "open");
  const mine = open.filter((t) => t.forYou);
  const others = open.filter((t) => !t.forYou);
  const answered = questions.filter((t) => t.thread.status === "answered");
  const groups = inbox.filter((t) => t.thread.kind === "position").sort((a, b) => GROUPS.indexOf(a.thread.positionGroup) - GROUPS.indexOf(b.thread.positionGroup));
  const myGroups = staff.find((s) => s.userId === me.id)?.groups ?? [];
  const uncovered = GROUPS.filter((g) => !staff.some((s) => s.groups.includes(g)));

  const row = (t: (typeof inbox)[number]) => (
    <li key={t.thread.id}>
      <Link href={`/t/${teamId}/messages/${t.thread.id}`} className="flex flex-wrap items-baseline justify-between gap-2 border-t border-line py-2 hover:text-brand">
        <span className="min-w-0">
          <b>{t.player ?? "A player"}</b> <span className="text-muted">{t.thread.positionGroup}</span> · {t.thread.subject}
          {t.thread.shared && <span className="ml-2 rounded bg-card-2 px-1.5 py-0.5 text-xs text-muted">shared with team</span>}
          {t.forYou && t.unread > 0 && <span className="ml-2 rounded bg-brand px-1.5 py-0.5 text-xs font-bold text-brand-ink">{t.unread} new</span>}
        </span>
        <span className="text-xs text-muted">
          To: {t.thread.toRole ? TO_LABEL[t.thread.toRole] : ""} · {when(t.thread.lastMessageAt)}
        </span>
      </Link>
    </li>
  );

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-4xl">Messages</h1>
          <p className="max-w-prose text-sm text-muted">
            A player&rsquo;s question goes to the coach they pick (their position coach, their side&rsquo;s coordinator, or the head coach) and to the head coach, so at least two coaches always see it. Nobody else is sent it or emailed, but any coach who answers messages can open any thread: nothing here is private between one coach and one player, and nothing is deleted.
          </p>
        </div>
        {access.can("team.manage") && <MessagingSwitch teamId={teamId} on={on} />}
      </div>
      {!on && <p className="card border-brand p-4 text-sm">Messages are off. Players can read what was sent but can&rsquo;t send anything new.</p>}

      <section className="card flex flex-col gap-1 p-4 text-sm">
        <h2 className="text-2xl">For you</h2>
        {mine.length ? <ul>{mine.map(row)}</ul> : <p className="text-muted">Nothing waiting on you.</p>}
      </section>

      {others.length > 0 && (
        <details className="card p-4 text-sm">
          <summary className="cursor-pointer text-lg">Not sent to you ({others.length})</summary>
          <p className="mt-1 text-muted">Not sent to you, and not counted in your unread. They&rsquo;re here so any coach can see what players and coaches say to each other.</p>
          <ul className="mt-2">{others.map(row)}</ul>
        </details>
      )}

      <section className="flex flex-col gap-2">
        <h2 className="text-2xl">Position groups</h2>
        <ul className="grid gap-2 sm:grid-cols-3">
          {groups.map((t) => (
            <li key={t.thread.id}>
              <Link href={`/t/${teamId}/messages/${t.thread.id}`} className="card flex flex-col gap-1 p-3 text-sm hover:border-brand">
                <span className="flex items-center justify-between gap-2">
                  <span className="text-lg">{GROUP_LABEL[t.thread.positionGroup] ?? t.thread.positionGroup}</span>
                  {t.unread > 0 && <span className="rounded bg-brand px-1.5 py-0.5 text-xs font-bold text-brand-ink">{t.unread} new</span>}
                </span>
                <span className="text-xs text-muted">
                  {t.messages} message{t.messages === 1 ? "" : "s"}
                  {t.forYou ? " · yours" : ""}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </section>

      {answered.length > 0 && (
        <details className="card p-4 text-sm">
          <summary className="cursor-pointer text-lg">Answered ({answered.length})</summary>
          <ul className="mt-2">{answered.map(row)}</ul>
        </details>
      )}

      <section className="card flex flex-col gap-3 p-4 text-sm">
        <h2 className="text-2xl">What you coach</h2>
        <p className="text-muted">
          A question to &ldquo;my position coach&rdquo; goes to the coach who has that player&rsquo;s group. A question to &ldquo;a coordinator&rdquo; goes to the coordinator for that player&rsquo;s side of the ball. The head coach gets both. Tick yours.
        </p>
        <MyGroups teamId={teamId} groups={[...COORDINATOR_PICKS, ...GROUPS].map((g) => ({ key: g, label: PICK_LABEL[g] ?? g }))} mine={myGroups} />
        <ul className="flex flex-col gap-1 text-muted">
          {staff.map((s) => (
            <li key={s.userId}>
              <b className="text-ink">{s.name}</b> ({ROLE_LABEL[asRole(s.role)]}): {s.groups.length ? s.groups.map((g) => PICK_LABEL[g] ?? g).join(", ") : "nothing picked"}
            </li>
          ))}
        </ul>
        <EmailMe teamId={teamId} on={wantsEmail} address={access.user.email} />
        <p className="text-muted">
          One email per thread until you open it. It says who wrote and what about, with a link; the player&rsquo;s words stay in the app.
          {!emailConfigured() && " Email isn\u2019t set up for RepWon yet, so nothing is sent for now."}
        </p>
        {uncovered.length > 0 && <p className="text-muted">No coach has picked {uncovered.map((g) => GROUP_LABEL[g] ?? g).join(", ")}. Questions from those players go to the head coach.</p>}
      </section>
    </div>
  );
}
