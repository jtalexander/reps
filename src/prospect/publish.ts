/**
 * What the public may see. Pure, and the only place that decides.
 *
 * Players are minors, so nothing is public by default. A profile is public
 * only when ALL of these hold:
 *   - the team's public page is on,
 *   - the player is on the roster,
 *   - a parent or guardian's consent is on record and not withdrawn,
 *   - a coach published the profile.
 * Then each group (measurables, quiz grades, highlights) appears only if its
 * own switch is on. The public shape below has no place to put contact
 * details, a date of birth, an address, a username or a guardian: they can't
 * leak because they can't be represented.
 */
import { formatHeight, progress, sourceLabel, type Better, type Category, type Point, type Progress } from "./metrics";

export const GROUPS = ["measurables", "grades", "highlights"] as const;
export type Group = (typeof GROUPS)[number];
export const GROUP_LABEL: Record<Group, string> = { measurables: "Strength and speed numbers", grades: "Football knowledge grades", highlights: "Highlight reels" };
export const GROUP_FIELD = { measurables: "showMeasurables", grades: "showGrades", highlights: "showHighlights" } as const;

export interface ConsentRow {
  grantedAt: Date | string | null;
  revokedAt: Date | string | null;
}

/** Consent counts when it was given and has not been withdrawn. */
export const consentValid = (c: ConsentRow | null | undefined) => Boolean(c && c.grantedAt && !c.revokedAt);

/** The consent that matters among a player's records: a live one if there is one. */
export function currentConsent<C extends ConsentRow>(rows: readonly C[]): C | null {
  return rows.find(consentValid) ?? null;
}

export interface PublishState {
  published: boolean;
  showMeasurables: boolean;
  showGrades: boolean;
  showHighlights: boolean;
}

/** Why a coach can't publish yet, in words for the coach; null when they can. */
export function publishBlocker(input: { consent: ConsentRow | null; publicOn: boolean; playerActive: boolean }): string | null {
  if (!input.playerActive) return "This player isn't on the roster.";
  if (!consentValid(input.consent)) return "A parent or guardian has to consent before anything about this player is published.";
  return null;
}

/** Whether the profile is public right now. Checked on every public read, not only when publishing. */
export function isPublic(input: { state: Pick<PublishState, "published">; consent: ConsentRow | null; publicOn: boolean; playerActive: boolean }): boolean {
  return input.publicOn && input.playerActive && input.state.published && consentValid(input.consent);
}

/** Which groups the public sees: none unless the profile itself is public. */
export function visibleGroups(input: Parameters<typeof isPublic>[0] & { state: PublishState }): Record<Group, boolean> {
  const on = isPublic(input);
  return { measurables: on && input.state.showMeasurables, grades: on && input.state.showGrades, highlights: on && input.state.showHighlights };
}

/** A grade is shown only once there are enough answers behind it to mean something. */
export const MIN_GRADED = 10;

export interface GradeInput {
  /** credit earned (half credit counts as 0.5) */
  credit: number;
  /** questions answered */
  total: number;
}
export interface Grade {
  percent: number;
  answered: number;
}
export function grade(g: GradeInput | null | undefined): Grade | null {
  if (!g || g.total < MIN_GRADED) return null;
  return { percent: Math.max(0, Math.min(100, Math.round((g.credit / g.total) * 100))), answered: g.total };
}

export interface MetricSeries {
  metricId: string;
  label: string;
  unit: string;
  category: Category;
  better: Better;
  points: Point[];
}

export interface PublicMeasurable {
  label: string;
  unit: string;
  category: Category;
  better: Better;
  progress: Progress;
  /** how the latest number was reported: "Verified by ...", "Self-reported", "Reported by staff" */
  latestSource: string;
}

export interface PublicProfile {
  name: string;
  jersey: string | null;
  positions: string[];
  gradYear: number | null;
  height: string;
  weightLb: number | null;
  bio: string;
  school: string;
  /** present only when the group is switched on */
  measurables?: PublicMeasurable[];
  grades?: { playbook: Grade | null; concepts: Grade | null };
  highlights?: Array<{ title: string; url: string }>;
}

export interface ProfileSource {
  publicOn: boolean;
  school: string;
  /** classYear is the roster's graduation year (the roster owns it; Prospect only shows it) */
  player: { name: string; jersey: string | null; positions: string[]; active: boolean; classYear: number | null };
  profile: (PublishState & { displayName: string; heightIn: number | null; weightLb: number | null; bio: string; publishedMetricIds: string[] }) | null;
  consent: ConsentRow | null;
  series: MetricSeries[];
  grades: { playbook: GradeInput | null; concepts: GradeInput | null };
  highlights: Array<{ title: string; url: string }>;
}

/**
 * The profile as the public sees it, or null when it isn't public. Everything
 * a recruiter page shows must come from here.
 */
export function publicProfile(src: ProfileSource): PublicProfile | null {
  const p = src.profile;
  if (!p) return null;
  const gate = { state: p, consent: src.consent, publicOn: src.publicOn, playerActive: src.player.active };
  if (!isPublic(gate)) return null;
  const show = visibleGroups(gate);
  const out: PublicProfile = {
    name: p.displayName.trim() || src.player.name,
    jersey: src.player.jersey,
    positions: [...src.player.positions],
    gradYear: src.player.classYear,
    height: formatHeight(p.heightIn),
    weightLb: p.weightLb,
    bio: p.bio,
    school: src.school,
  };
  if (show.measurables) {
    out.measurables = src.series
      .filter((s) => p.publishedMetricIds.includes(s.metricId))
      .flatMap((s) => {
        const pr = progress(s.points, s.better);
        return pr ? [{ label: s.label, unit: s.unit, category: s.category, better: s.better, progress: pr, latestSource: sourceLabel(pr.latest) }] : [];
      });
  }
  if (show.grades) out.grades = { playbook: grade(src.grades.playbook), concepts: grade(src.grades.concepts) };
  if (show.highlights) out.highlights = src.highlights.map((h) => ({ title: h.title, url: h.url }));
  return out;
}

/** The card on the team's players page: basics only. */
export interface PublicCard {
  token: string;
  name: string;
  jersey: string | null;
  positions: string[];
  gradYear: number | null;
  height: string;
  weightLb: number | null;
}
