/** Common staff titles. A title is a label only; the role decides what a coach can do. */
export const COACH_TITLES = [
  "Offensive Coordinator",
  "Defensive Coordinator",
  "Special Teams Coordinator",
  "QB Coach",
  "RB Coach",
  "WR Coach",
  "TE Coach",
  "OL Coach",
  "DL Coach",
  "LB Coach",
  "DB Coach",
  "Strength Coach",
  "Athletic Trainer",
  "Team Manager",
] as const;

/** The dropdown value for "Other…", which opens a box to type a title. */
export const OTHER_TITLE = "__other";

/** The title a coach's title form asks for: the picked one, or the typed one under "Other…". */
export function titleFromForm(fd: FormData): string {
  const pick = String(fd.get("pick") ?? "");
  const raw = pick === OTHER_TITLE ? fd.get("custom") : fd.has("pick") ? pick : fd.get("title");
  return String(raw ?? "").trim().slice(0, 40);
}
