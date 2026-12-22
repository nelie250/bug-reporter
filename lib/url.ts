/**
 * Removes the query string and hash from a URL before it is stored in a report.
 * Returns null when the input is not a valid absolute URL.
 */
export function stripQueryAndHash(rawUrl: string): string | null {
  try {
    const url = new URL(rawUrl);
    url.search = '';
    url.hash = '';
    return url.toString();
  } catch {
    return null;
  }
}

/**
 * True when both URLs point at the same document, ignoring the hash (a hash
 * change does not load a new page). False if either URL is invalid.
 */
export function isSamePage(a: string, b: string): boolean {
  try {
    const first = new URL(a);
    const second = new URL(b);
    first.hash = '';
    second.hash = '';
    return first.href === second.href;
  } catch {
    return false;
  }
}
