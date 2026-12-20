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
