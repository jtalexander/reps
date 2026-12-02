/** Links a coach pastes in: highlight reels and camp registration pages. Pure. */

function parse(raw: string): URL | null {
  const text = raw.trim();
  if (!text || text.length > 500) return null;
  try {
    const url = new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`);
    // https only, no credentials in the address
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    if (url.username || url.password) return null;
    url.protocol = "https:";
    return url;
  } catch {
    return null;
  }
}

/** Where highlight reels may live. Links only; nothing is fetched from these hosts. */
export const HIGHLIGHT_HOSTS: readonly string[] = ["hudl.com"];

const onHost = (hostname: string, hosts: readonly string[]) => hosts.some((h) => hostname === h || hostname.endsWith(`.${h}`));

/** A Hudl link, tidied, or null when it isn't one. */
export function highlightUrl(raw: string): string | null {
  const url = parse(raw);
  return url && onHost(url.hostname.toLowerCase(), HIGHLIGHT_HOSTS) ? url.toString() : null;
}

/** Any https link (a camp's registration page), tidied, or null. */
export function webUrl(raw: string): string | null {
  const url = parse(raw);
  return url && url.hostname.includes(".") ? url.toString() : null;
}

/** The public address of a team's page: lowercase letters, numbers and dashes. */
export function cleanSlug(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
}
