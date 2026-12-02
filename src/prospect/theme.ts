/**
 * A team's public pages in the school's colors, not RepWon's. Pure: two
 * colors in, a set of CSS variables out, with text colors chosen so they can
 * always be read.
 */

export const cleanColor = (raw: string, fallback: string) => (/^#[0-9a-f]{6}$/i.test(raw.trim()) ? raw.trim().toLowerCase() : fallback);

function luminance(hex: string): number {
  const channel = (i: number) => {
    const v = parseInt(hex.slice(i, i + 2), 16) / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
}

export function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

/** Black or white, whichever reads better on this color. */
export const inkOn = (hex: string) => (contrast(hex, "#111111") >= contrast(hex, "#ffffff") ? "#111111" : "#ffffff");

const PAGE = "#f6f6f4";
const TEXT = "#16181d";

/**
 * The variables the app's styles already read (globals.css), set for a light
 * page in the school's colors. An accent too pale to read on the page falls
 * back to the text color for links and labels.
 */
export function themeVars(primaryRaw: string, secondaryRaw: string): Record<string, string> {
  const primary = cleanColor(primaryRaw, "#1d3557");
  const secondary = cleanColor(secondaryRaw, "#e1b235");
  const readable = (c: string) => (contrast(c, PAGE) >= 3 ? c : TEXT);
  return {
    "--bg": PAGE,
    "--card": "#ffffff",
    "--card-2": "#eeeeea",
    "--ink": TEXT,
    "--muted": "#5c6270",
    "--line": "#dcdcd6",
    "--brand": readable(primary),
    "--brand-hover": readable(primary),
    "--brand-ink": inkOn(readable(primary)),
    "--accent": secondary,
    "--accent-ink": inkOn(secondary),
    "--school": primary,
    "--school-ink": inkOn(primary),
    "--school-2": secondary,
    "--school-2-ink": inkOn(secondary),
    "--ok": "#12704a",
    "--ok-bg": "#e2f3ea",
    "--bad": "#a3271c",
    "--bad-bg": "#fbe6e3",
    "color-scheme": "light",
  };
}
