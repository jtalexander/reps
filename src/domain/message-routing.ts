/**
 * Who a player's message is sent to. Pure: the server passes in the staff who
 * answer messages (role + what each ticked under "What you coach").
 *
 * Messages involve minors, so every question reaches at least two adults, and
 * every coach who answers messages can still open any thread. Being "sent" a
 * thread means it lands in that coach's For you list and inbox email; it
 * decides clutter, never who is allowed to read.
 */

export type ToRole = "position_coach" | "coordinator" | "head_coach";

/**
 * A coordinator's side of the ball, ticked the same way as position groups.
 * These are not threads: they decide which coordinator a question to "a
 * coordinator" goes to.
 */
export const COORDINATOR_PICKS = ["OC", "DC"] as const;
const SIDE_OF_GROUP: Record<string, "OC" | "DC"> = { QB: "OC", RB: "OC", WR: "OC", TE: "OC", OL: "OC", DL: "DC", LB: "DC", DB: "DC" };

/** A coach who answers messages: the role on this team, and the groups and coordinator sides ticked. */
export interface RoutingCoach {
  userId: string;
  role: string;
  groups: string[];
}

/** What routing needs to know about a thread. */
export interface RoutedThread {
  kind: string;
  positionGroup: string;
  toRole: string | null;
}

/** The groups and sides some coach has ticked, plus a marker when a coach holds the Coordinator role. */
export function coveredPicks(staff: RoutingCoach[]): Set<string> {
  const covered = new Set(staff.flatMap((c) => c.groups));
  if (staff.some((c) => c.role === "coordinator")) covered.add("__coordinator_role");
  return covered;
}

/**
 * Whether this coach is the coordinator for a player in `positionGroup`. A
 * coach who ticked Offensive or Defensive Coordinator coordinates that side
 * (and players with no side, such as specialists). A coach with the
 * Coordinator role who ticked neither coordinates every side. When nobody
 * does either for this side, the head coach is its coordinator.
 */
export function coordinatorFor(positionGroup: string, coach: { role: string }, myGroups: string[], covered: Set<string>): boolean {
  const side = SIDE_OF_GROUP[positionGroup];
  const picks = myGroups.filter((g) => (COORDINATOR_PICKS as readonly string[]).includes(g));
  if (picks.length) return !side || picks.includes(side);
  if (coach.role === "coordinator") return true;
  const anyone = side ? covered.has(side) : COORDINATOR_PICKS.some((p) => covered.has(p));
  return !anyone && !covered.has("__coordinator_role") && coach.role === "owner";
}

/** The coaches of a position group (who ticked it), in staff order. */
export function positionCoaches(positionGroup: string, staff: RoutingCoach[]): string[] {
  return staff.filter((c) => c.groups.includes(positionGroup)).map((c) => c.userId);
}

/** The coordinators for a position group's side, in staff order. */
export function coordinators(positionGroup: string, staff: RoutingCoach[]): string[] {
  const covered = coveredPicks(staff);
  return staff.filter((c) => coordinatorFor(positionGroup, c, c.groups, covered)).map((c) => c.userId);
}

/**
 * The coaches a thread is sent to.
 *
 * - A question goes to whom the player picked, and the head coach:
 *   "my position coach" → the coaches of the player's group + head coach;
 *   "a coordinator" → the coordinator for the player's side + head coach;
 *   "the head coach" → the head coach.
 *   Never to a coach of another group: a DB's question to his position coach
 *   doesn't reach the RB coach.
 * - Every question reaches at least two adults. When the pick and the head
 *   coach are one person (or nobody), the next in line is added: the
 *   position coach, then the side's coordinator, then an admin, then any
 *   other coach.
 * - A position group's thread goes to the coaches of that group and the head
 *   coach.
 */
export function recipientsFor(thread: RoutedThread, staff: RoutingCoach[]): Set<string> {
  const head = staff.filter((c) => c.role === "owner").map((c) => c.userId);
  const position = positionCoaches(thread.positionGroup, staff);
  const out = new Set<string>(head);
  if (thread.kind === "position") {
    for (const id of position) out.add(id);
    return out;
  }
  const coord = coordinators(thread.positionGroup, staff);
  const picked = thread.toRole === "coordinator" ? coord : thread.toRole === "head_coach" ? [] : position;
  for (const id of picked) out.add(id);
  const nextInLine = [...position, ...coord, ...staff.filter((c) => c.role === "admin").map((c) => c.userId), ...staff.map((c) => c.userId)];
  for (const id of nextInLine) {
    if (out.size >= 2) break;
    out.add(id);
  }
  return out;
}
