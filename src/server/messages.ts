/**
 * Messages between players and coaches. Callers authorize first; every query
 * is scoped by teamId.
 *
 * The rules, because the players are minors:
 * - No private line between one adult and one player. Every coach who may
 *   answer messages can read every thread; "who it's for" only decides whose
 *   list it sits at the top of.
 * - Players can't message each other, except in their position group's
 *   thread, which the coaches are in.
 * - Text only. Nothing is deleted: a removed message is hidden from players
 *   and kept.
 */
import "server-only";
import { and, asc, desc, eq, gte, isNull, sql } from "drizzle-orm";
import { db, type Db } from "@/db";
import { coachNotify, coachPositions, messageReads, messages, messageThreads, teamMessaging } from "@/db/messages-schema";
import { players, plays, teamCoaches, users } from "@/db/schema";
import { topics } from "@/db/teach-schema";
import { POSITION_GROUPS } from "@/domain/positions";
import { sendEmail, type Email } from "@/lib/email";
import { asRole, can, type Overrides } from "@/shared/access/permissions";

export type Thread = typeof messageThreads.$inferSelect;
export type Message = typeof messages.$inferSelect;
export type ToRole = "position_coach" | "coordinator" | "head_coach";
export type AboutKind = "general" | "topic" | "play";

const UUID = /^[0-9a-f-]{36}$/i;
export const MAX_MESSAGE = 1000;
/** A player can send this many messages an hour. Enough for real questions, not for a flood. */
const PLAYER_HOURLY = 30;

export const GROUPS = Object.keys(POSITION_GROUPS);
export const GROUP_LABEL: Record<string, string> = {
  QB: "Quarterbacks",
  RB: "Running backs",
  WR: "Receivers",
  TE: "Tight ends",
  OL: "Offensive line",
  DL: "Defensive line",
  LB: "Linebackers",
  DB: "Defensive backs",
  SP: "Specialists",
};
/**
 * A coordinator's side of the ball, picked the same way as position groups.
 * These are not threads: they decide which coordinator a player's question
 * to "a coordinator" goes to first.
 */
export const COORDINATOR_PICKS = ["OC", "DC"] as const;
export const COORDINATOR_LABEL: Record<string, string> = { OC: "Offensive Coordinator", DC: "Defensive Coordinator" };
const SIDE_OF_GROUP: Record<string, "OC" | "DC"> = { QB: "OC", RB: "OC", WR: "OC", TE: "OC", OL: "OC", DL: "DC", LB: "DC", DB: "DC" };
/** Every label a coach can tick. */
export const PICK_LABEL: Record<string, string> = { ...GROUP_LABEL, ...COORDINATOR_LABEL };
export const TO_LABEL: Record<ToRole, string> = { position_coach: "Position coach", coordinator: "Coordinator", head_coach: "Head coach" };

/** The position groups a player's positions fall in. */
export function groupsOf(positions: string[]): string[] {
  const mine = positions.map((p) => p.toUpperCase());
  return GROUPS.filter((g) => mine.some((p) => p === g || (POSITION_GROUPS[g] ?? []).includes(p)));
}

const clean = (body: string) => body.replace(/\r/g, "").trim().slice(0, MAX_MESSAGE);
const playerKey = (id: string) => `p:${id}`;
const userKey = (id: string) => `u:${id}`;

// ---------- on or off ----------

export async function messagingOn(teamId: string, database: Db = db): Promise<boolean> {
  const [row] = await database.select({ enabled: teamMessaging.enabled }).from(teamMessaging).where(eq(teamMessaging.teamId, teamId));
  return row?.enabled ?? true;
}

export async function setMessaging(teamId: string, enabled: boolean, userId: string, database: Db = db) {
  await database
    .insert(teamMessaging)
    .values({ teamId, enabled, updatedBy: userId })
    .onConflictDoUpdate({ target: teamMessaging.teamId, set: { enabled, updatedBy: userId, updatedAt: new Date() } });
}

// ---------- which coach handles which positions ----------

export async function coachGroups(teamId: string, database: Db = db): Promise<Record<string, string[]>> {
  const rows = await database.select().from(coachPositions).where(eq(coachPositions.teamId, teamId));
  const out: Record<string, string[]> = {};
  for (const r of rows) (out[r.userId] ??= []).push(r.positionGroup);
  return out;
}

export async function setCoachGroups(teamId: string, userId: string, groups: string[], database: Db = db) {
  const keep = [...new Set(groups.filter((g) => GROUPS.includes(g) || (COORDINATOR_PICKS as readonly string[]).includes(g)))];
  await database.transaction(async (tx) => {
    await tx.delete(coachPositions).where(and(eq(coachPositions.teamId, teamId), eq(coachPositions.userId, userId)));
    if (keep.length) await tx.insert(coachPositions).values(keep.map((positionGroup) => ({ teamId, userId, positionGroup })));
  });
}

// ---------- reading ----------

async function unreadCounts(teamId: string, reader: string, threadIds: string[], database: Db): Promise<Map<string, number>> {
  if (!threadIds.length) return new Map();
  const rows = await database.execute(sql`
    select m.thread_id as "threadId", count(*)::int as n
    from ${messages} m
    left join ${messageReads} r on r.thread_id = m.thread_id and r.reader = ${reader}
    where m.team_id = ${teamId} and m.thread_id in (${sql.join(threadIds.map((id) => sql`${id}::uuid`), sql`, `)})
      and (r.read_at is null or m.created_at > r.read_at)
      and m.removed_at is null
      and ${reader.startsWith("p:") ? sql`m.author_player_id is distinct from ${reader.slice(2)}::uuid` : sql`m.author_user_id is distinct from ${reader.slice(2)}::uuid`}
    group by m.thread_id`);
  return new Map((rows.rows as Array<{ threadId: string; n: number }>).map((r) => [r.threadId, r.n]));
}

async function markRead(teamId: string, threadId: string, reader: string, database: Db) {
  await database
    .insert(messageReads)
    .values({ teamId, threadId, reader })
    .onConflictDoUpdate({ target: [messageReads.threadId, messageReads.reader], set: { readAt: new Date() } });
}

/** Make sure each of these position groups has its thread. */
async function ensurePositionThreads(teamId: string, groups: string[], database: Db) {
  for (const g of groups) {
    await database
      .insert(messageThreads)
      .values({ teamId, kind: "position", positionGroup: g, subject: GROUP_LABEL[g] ?? g })
      .onConflictDoNothing();
  }
}

// ---------- players ----------

export interface PlayerRef {
  id: string;
  name: string;
  positions: string[];
}

/** Whether a player may read a thread: his own questions, his position groups' threads, and questions a teammate chose to share. */
function playerMaySee(thread: Thread, player: PlayerRef): boolean {
  if (thread.kind === "question") return thread.playerId === player.id || thread.shared;
  return groupsOf(player.positions).includes(thread.positionGroup);
}

/** Whether a player may write in a thread. A shared question is read-only for everyone but the player who asked it. */
function playerMayWrite(thread: Thread, player: PlayerRef): boolean {
  if (thread.kind === "question") return thread.playerId === player.id;
  return groupsOf(player.positions).includes(thread.positionGroup);
}

/** A player's threads: his position groups' threads and his own questions, newest activity first. */
export async function playerThreads(teamId: string, player: PlayerRef, database: Db = db) {
  const groups = groupsOf(player.positions);
  await ensurePositionThreads(teamId, groups, database);
  const rows = (await database.select().from(messageThreads).where(eq(messageThreads.teamId, teamId)).orderBy(desc(messageThreads.lastMessageAt))).filter((t) => playerMaySee(t, player));
  const unread = await unreadCounts(teamId, playerKey(player.id), rows.map((t) => t.id), database);
  return rows.map((t) => ({ thread: t, unread: unread.get(t.id) ?? 0, mine: t.kind !== "question" || t.playerId === player.id }));
}

export async function playerUnread(teamId: string, player: PlayerRef, database: Db = db): Promise<number> {
  // a teammate's shared question is there to read, not something waiting on this player
  return (await playerThreads(teamId, player, database)).filter((t) => t.mine).reduce((n, t) => n + t.unread, 0);
}

async function throttle(teamId: string, playerId: string, database: Db) {
  const [r] = await database
    .select({ n: sql<number>`count(*)::int` })
    .from(messages)
    .where(and(eq(messages.teamId, teamId), eq(messages.authorPlayerId, playerId), gte(messages.createdAt, new Date(Date.now() - 3_600_000))));
  if ((r?.n ?? 0) >= PLAYER_HOURLY) throw new Error("That's a lot of messages in an hour. Give your coaches a chance to answer.");
}

/** What a question can be about: the team's own topics and approved plays, by name. */
export async function aboutChoices(teamId: string, database: Db = db) {
  const [topicRows, playRows] = await Promise.all([
    database.select({ id: topics.id, name: topics.name }).from(topics).where(and(eq(topics.teamId, teamId), eq(topics.archived, false))).orderBy(asc(topics.name)),
    database.select({ id: plays.id, name: plays.name }).from(plays).where(and(eq(plays.teamId, teamId), eq(plays.status, "approved"), eq(plays.archived, false))).orderBy(asc(plays.name)),
  ]);
  return { topics: topicRows, plays: playRows };
}

/** A player asks the staff a question. */
export async function startQuestion(teamId: string, player: PlayerRef, input: { to: string; aboutKind: string; aboutId: string | null; body: string; shared?: boolean }, database: Db = db): Promise<string> {
  if (!(await messagingOn(teamId, database))) throw new Error("Messages are turned off for your team.");
  const body = clean(input.body);
  if (!body) throw new Error("Type your question.");
  const to = (["position_coach", "coordinator", "head_coach"] as const).find((r) => r === input.to);
  if (!to) throw new Error("Pick who it's for.");
  await throttle(teamId, player.id, database);
  let aboutKind: AboutKind = "general";
  let aboutId: string | null = null;
  let aboutLabel = "";
  if ((input.aboutKind === "topic" || input.aboutKind === "play") && input.aboutId && UUID.test(input.aboutId)) {
    const choices = await aboutChoices(teamId, database);
    const hit = (input.aboutKind === "topic" ? choices.topics : choices.plays).find((x) => x.id === input.aboutId);
    if (hit) {
      aboutKind = input.aboutKind;
      aboutId = hit.id;
      aboutLabel = hit.name;
    }
  }
  const subject = aboutLabel || body.split("\n")[0]!.slice(0, 60);
  return database.transaction(async (tx) => {
    const [thread] = await tx
      .insert(messageThreads)
      .values({ teamId, kind: "question", positionGroup: groupsOf(player.positions)[0] ?? "", playerId: player.id, toRole: to, aboutKind, aboutId, aboutLabel, subject, shared: input.shared === true })
      .returning({ id: messageThreads.id });
    await tx.insert(messages).values({ teamId, threadId: thread!.id, authorPlayerId: player.id, authorName: player.name, fromCoach: false, body });
    return thread!.id;
  });
}

async function getThread(teamId: string, threadId: string, database: Db): Promise<Thread | null> {
  if (!UUID.test(threadId)) return null;
  const [t] = await database.select().from(messageThreads).where(and(eq(messageThreads.teamId, teamId), eq(messageThreads.id, threadId)));
  return t ?? null;
}

/** A thread as a player sees it: removed messages show as removed, without their text. Opening it marks it read. */
export async function threadForPlayer(teamId: string, player: PlayerRef, threadId: string, database: Db = db) {
  const thread = await getThread(teamId, threadId, database);
  if (!thread || !playerMaySee(thread, player)) return null;
  const rows = await database.select().from(messages).where(and(eq(messages.teamId, teamId), eq(messages.threadId, thread.id))).orderBy(asc(messages.createdAt));
  await markRead(teamId, thread.id, playerKey(player.id), database);
  return { thread, canWrite: playerMayWrite(thread, player), messages: rows.map((m) => ({ id: m.id, author: m.authorName, fromCoach: m.fromCoach, mine: m.authorPlayerId === player.id, at: m.createdAt, removed: !!m.removedAt, body: m.removedAt ? "" : m.body })) };
}

/** Stop (or start) sharing a question with the team. For a coach, or the player who asked. */
export async function setThreadShared(teamId: string, threadId: string, shared: boolean, database: Db = db) {
  if (!UUID.test(threadId)) return;
  await database
    .update(messageThreads)
    .set({ shared })
    .where(and(eq(messageThreads.teamId, teamId), eq(messageThreads.id, threadId), eq(messageThreads.kind, "question")));
}

export async function postAsPlayer(teamId: string, player: PlayerRef, threadId: string, text: string, database: Db = db) {
  if (!(await messagingOn(teamId, database))) throw new Error("Messages are turned off for your team.");
  const thread = await getThread(teamId, threadId, database);
  if (!thread || !playerMaySee(thread, player)) throw new Error("Thread not found.");
  if (!playerMayWrite(thread, player)) throw new Error("Only the player who asked can add to this question. Ask your own to follow up.");
  const body = clean(text);
  if (!body) throw new Error("Type a message.");
  await throttle(teamId, player.id, database);
  await database.insert(messages).values({ teamId, threadId: thread.id, authorPlayerId: player.id, authorName: player.name, fromCoach: false, body });
  // a player writing again reopens a question the staff had marked answered
  await database.update(messageThreads).set({ lastMessageAt: new Date(), ...(thread.kind === "question" ? { status: "open" as const } : {}) }).where(eq(messageThreads.id, thread.id));
  await markRead(teamId, thread.id, playerKey(player.id), database);
}

// ---------- coaches ----------

export interface CoachRef {
  id: string;
  name: string;
  role: string;
}

/**
 * Whether a question to "a coordinator" is this coach's. A coach who ticked
 * Offensive or Defensive Coordinator gets the questions from that side of the
 * ball (and from players with no side, such as specialists). A coach with the
 * Coordinator role who ticked neither gets them all, as before.
 */
export function coordinatorFor(positionGroup: string, coach: { role: string }, myGroups: string[], coveredGroups: Set<string>): boolean {
  const side = SIDE_OF_GROUP[positionGroup];
  const picks = myGroups.filter((g) => (COORDINATOR_PICKS as readonly string[]).includes(g));
  if (picks.length) return !side || picks.includes(side);
  if (coach.role === "coordinator") return true;
  // nobody coordinates this side and nobody has the Coordinator role: the head coach answers
  const anyone = side ? coveredGroups.has(side) : COORDINATOR_PICKS.some((p) => coveredGroups.has(p));
  return !anyone && !coveredGroups.has("__coordinator_role") && coach.role === "owner";
}

/**
 * Whether a thread lands in this coach's list (and inbox email). A player's
 * message goes to three people: his position coach, the coordinator for his
 * side of the ball, and the head coach. A DB coach isn't sent the linemen's
 * questions. Every coach who answers messages can still open any thread:
 * nothing is ever private between one coach and one player.
 */
export function forCoach(thread: Pick<Thread, "positionGroup">, coach: { role: string }, myGroups: string[], coveredGroups: Set<string>): boolean {
  if (coach.role === "owner") return true;
  if (myGroups.includes(thread.positionGroup)) return true;
  return coordinatorFor(thread.positionGroup, coach, myGroups, coveredGroups);
}

/** The groups and coordinator picks some coach has ticked, plus a marker when a coach holds the Coordinator role. */
async function coveredPicks(teamId: string, groups: Record<string, string[]>, database: Db): Promise<Set<string>> {
  const covered = new Set(Object.values(groups).flat());
  const [hasRole] = await database
    .select({ userId: teamCoaches.userId })
    .from(teamCoaches)
    .where(and(eq(teamCoaches.teamId, teamId), eq(teamCoaches.role, "coordinator")))
    .limit(1);
  if (hasRole) covered.add("__coordinator_role");
  return covered;
}

/** Every thread on the team for a coach, with whether it is his to answer and what is unread. */
export async function coachInbox(teamId: string, coach: CoachRef, database: Db = db) {
  await ensurePositionThreads(teamId, GROUPS, database);
  const groups = await coachGroups(teamId, database);
  const mine = groups[coach.id] ?? [];
  const covered = await coveredPicks(teamId, groups, database);
  const rows = await database
    .select({ thread: messageThreads, player: players.name })
    .from(messageThreads)
    .leftJoin(players, eq(players.id, messageThreads.playerId))
    .where(eq(messageThreads.teamId, teamId))
    .orderBy(desc(messageThreads.lastMessageAt));
  const unread = await unreadCounts(teamId, userKey(coach.id), rows.map((r) => r.thread.id), database);
  const counts = await database
    .select({ threadId: messages.threadId, n: sql<number>`count(*)::int` })
    .from(messages)
    .where(eq(messages.teamId, teamId))
    .groupBy(messages.threadId);
  const size = new Map(counts.map((c) => [c.threadId, c.n]));
  return rows.map((r) => ({ thread: r.thread, player: r.player, forYou: forCoach(r.thread, coach, mine, covered), unread: unread.get(r.thread.id) ?? 0, messages: size.get(r.thread.id) ?? 0 }));
}

export async function coachUnread(teamId: string, coach: CoachRef, database: Db = db): Promise<number> {
  return (await coachInbox(teamId, coach, database)).reduce((n, t) => n + t.unread, 0);
}

/**
 * Unread messages in the threads sent to this coach, for the badge in the top
 * bar on every coach page: reads only (coachInbox also makes sure the position
 * group threads exist, which isn't needed for a count).
 */
export async function coachUnreadForYou(teamId: string, coach: CoachRef, database: Db = db): Promise<number> {
  const groups = await coachGroups(teamId, database);
  const mine = groups[coach.id] ?? [];
  const covered = await coveredPicks(teamId, groups, database);
  const rows = await database.select().from(messageThreads).where(eq(messageThreads.teamId, teamId));
  const yours = rows.filter((t) => forCoach(t, coach, mine, covered));
  if (!yours.length) return 0;
  const unread = await unreadCounts(teamId, userKey(coach.id), yours.map((t) => t.id), database);
  return [...unread.values()].reduce((n, u) => n + u, 0);
}

/** A thread as the staff sees it: everything, including removed messages and who removed them. Opening it marks it read. */
export async function threadForCoach(teamId: string, coach: CoachRef, threadId: string, database: Db = db) {
  const thread = await getThread(teamId, threadId, database);
  if (!thread) return null;
  const rows = await database.select().from(messages).where(and(eq(messages.teamId, teamId), eq(messages.threadId, thread.id))).orderBy(asc(messages.createdAt));
  const [asker] = thread.playerId ? await database.select({ name: players.name, positions: players.positions }).from(players).where(and(eq(players.teamId, teamId), eq(players.id, thread.playerId))) : [];
  await markRead(teamId, thread.id, userKey(coach.id), database);
  return { thread, asker: asker ?? null, messages: rows };
}

export async function postAsCoach(teamId: string, coach: CoachRef, threadId: string, text: string, database: Db = db) {
  const thread = await getThread(teamId, threadId, database);
  if (!thread) throw new Error("Thread not found.");
  const body = clean(text);
  if (!body) throw new Error("Type a message.");
  await database.insert(messages).values({ teamId, threadId: thread.id, authorUserId: coach.id, authorName: coach.name, fromCoach: true, body });
  await database.update(messageThreads).set({ lastMessageAt: new Date(), ...(thread.kind === "question" ? { status: "answered" as const } : {}) }).where(eq(messageThreads.id, thread.id));
  await markRead(teamId, thread.id, userKey(coach.id), database);
}

export async function setThreadStatus(teamId: string, threadId: string, status: "open" | "answered", database: Db = db) {
  if (!UUID.test(threadId)) return;
  await database.update(messageThreads).set({ status }).where(and(eq(messageThreads.teamId, teamId), eq(messageThreads.id, threadId), eq(messageThreads.kind, "question")));
}

/** Hide a message from players. The text stays in the record. */
export async function removeMessage(teamId: string, messageId: string, userId: string, database: Db = db): Promise<Message | null> {
  if (!UUID.test(messageId)) return null;
  const [row] = await database
    .update(messages)
    .set({ removedAt: new Date(), removedBy: userId })
    .where(and(eq(messages.teamId, teamId), eq(messages.id, messageId), isNull(messages.removedAt)))
    .returning();
  return row ?? null;
}

/** The staff with their position groups, for the messages page. */
export async function staffGroups(teamId: string, database: Db = db) {
  const coaches = await database
    .select({ userId: users.id, name: users.name, role: teamCoaches.role })
    .from(teamCoaches)
    .innerJoin(users, eq(users.id, teamCoaches.userId))
    .where(eq(teamCoaches.teamId, teamId))
    .orderBy(asc(users.name));
  const groups = await coachGroups(teamId, database);
  return coaches.map((c) => ({ ...c, groups: groups[c.userId] ?? [] }));
}

/** Names of the coaches a "to" choice reaches, so a player knows who will see it first. */
export async function whoAnswers(teamId: string, player: PlayerRef, database: Db = db): Promise<Record<ToRole, string>> {
  const staff = await staffGroups(teamId, database);
  const mine = groupsOf(player.positions);
  const names = (rows: typeof staff) => rows.map((c) => c.name).join(", ");
  const head = staff.filter((c) => c.role === "owner");
  const position = staff.filter((c) => c.groups.some((g) => mine.includes(g)));
  const covered = new Set(staff.flatMap((c) => c.groups));
  if (staff.some((c) => c.role === "coordinator")) covered.add("__coordinator_role");
  const coordinators = staff.filter((c) => coordinatorFor(mine[0] ?? "", c, c.groups, covered));
  return { position_coach: names(position.length ? position : head), coordinator: names(coordinators), head_coach: names(head) };
}

// ---------- email to coaches ----------

export async function emailPref(teamId: string, userId: string, database: Db = db): Promise<boolean> {
  const [row] = await database.select({ email: coachNotify.email }).from(coachNotify).where(and(eq(coachNotify.teamId, teamId), eq(coachNotify.userId, userId)));
  return row?.email ?? true;
}

export async function setEmailPref(teamId: string, userId: string, email: boolean, database: Db = db) {
  await database.insert(coachNotify).values({ teamId, userId, email }).onConflictDoUpdate({ target: [coachNotify.teamId, coachNotify.userId], set: { email } });
}

/**
 * The emails to send because a player just wrote in a thread: one to each
 * coach the thread is for, who answers messages, wants email, and had nothing
 * unread there already (so a coach gets one email per thread until he opens
 * it, not one per message).
 *
 * The email says who wrote and what it is about, and links to the app. It
 * never carries what the player wrote: a minor's words stay in the app.
 * `overrides` is the team's changes to what each role may do.
 */
export async function coachEmailsFor(teamId: string, threadId: string, origin: string, overrides: Overrides, database: Db = db): Promise<Email[]> {
  const thread = await getThread(teamId, threadId, database);
  if (!thread) return [];
  const staff = await database
    .select({ id: users.id, name: users.name, email: users.email, role: teamCoaches.role })
    .from(teamCoaches)
    .innerJoin(users, eq(users.id, teamCoaches.userId))
    .where(eq(teamCoaches.teamId, teamId));
  const [groups, prefs, reads, fromPlayers] = await Promise.all([
    coachGroups(teamId, database),
    database.select().from(coachNotify).where(eq(coachNotify.teamId, teamId)),
    database.select().from(messageReads).where(eq(messageReads.threadId, thread.id)),
    database
      .select({ at: messages.createdAt, author: messages.authorName })
      .from(messages)
      .where(and(eq(messages.threadId, thread.id), eq(messages.fromCoach, false), isNull(messages.removedAt)))
      .orderBy(desc(messages.createdAt)),
  ]);
  const newest = fromPlayers[0];
  if (!newest) return [];
  const covered = await coveredPicks(teamId, groups, database);
  const what = thread.kind === "position" ? `wrote in the ${GROUP_LABEL[thread.positionGroup] ?? thread.positionGroup} thread` : thread.aboutLabel ? `asked you about ${thread.aboutLabel}` : "sent you a question";
  const out: Email[] = [];
  for (const c of staff) {
    if (!can(asRole(c.role), "messages.reply", overrides)) continue;
    if (!forCoach(thread, { role: c.role }, groups[c.id] ?? [], covered)) continue;
    if (prefs.find((p) => p.userId === c.id)?.email === false) continue;
    // already something from a player he hasn't opened: he has been told
    const readAt = reads.find((r) => r.reader === userKey(c.id))?.readAt ?? null;
    const unreadBefore = fromPlayers.slice(1).some((m) => !readAt || m.at > readAt);
    if (unreadBefore) continue;
    out.push({
      to: c.email,
      subject: `${newest.author} ${what}`,
      text: `${newest.author} ${what} on RepWon.\n\nRead it and answer here:\n${origin}/t/${teamId}/messages/${thread.id}\n\nThe message itself is not in this email. To stop these emails, open Messages in RepWon and untick "Email me".`,
    });
  }
  return out;
}

/** Send them. Never throws: a mail problem must not undo a player's message. */
export async function notifyCoaches(teamId: string, threadId: string, origin: string | null, overrides: Overrides, database: Db = db) {
  if (!origin) return;
  try {
    for (const email of await coachEmailsFor(teamId, threadId, origin, overrides, database)) {
      const r = await sendEmail(email);
      if (!r.sent && r.reason === "failed") console.error("message email failed", r.detail);
    }
  } catch (err) {
    console.error("message email failed", err);
  }
}
