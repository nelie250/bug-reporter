import { z } from 'zod/mini';

export interface RepoRef {
  owner: string;
  repo: string;
}

export type ParseRepoResult =
  { ok: true; ref: RepoRef } | { ok: false; error: string };

/**
 * GitHub's sign-up form allows 1–39 letters, digits and hyphens, not starting
 * or ending with a hyphen. No official doc states this, so the check is kept
 * loose: older accounts may have double hyphens.
 */
const OWNER_PATTERN = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$/;

/** GitHub docs: at most 100 ASCII letters, digits, ".", "-" and "_". */
const REPO_PATTERN = /^[A-Za-z0-9._-]{1,100}$/;

const EXAMPLE = 'for example octo-org/shop';

/**
 * Reads "owner/repository" from what the tester typed. Also accepts a pasted
 * GitHub URL, "github.com/owner/repo", or a trailing ".git".
 */
export function parseRepo(input: string): ParseRepoResult {
  let text = input.trim();
  if (text === '') {
    return {
      ok: false,
      error: `Enter the GitHub repository as owner/repository, ${EXAMPLE}.`,
    };
  }

  text = text
    .replace(/^https?:\/\//i, '')
    .replace(/^(www\.)?github\.com\//i, '')
    .replace(/\/+$/, '')
    .replace(/\.git$/i, '');

  const parts = text.split('/');
  const [owner, repo] = parts;
  if (parts.length !== 2 || !owner || !repo) {
    return {
      ok: false,
      error: `Use the form owner/repository, ${EXAMPLE}.`,
    };
  }

  if (!OWNER_PATTERN.test(owner)) {
    return {
      ok: false,
      error:
        'The owner can only use letters, digits and single hyphens, up to 39 characters.',
    };
  }

  if (!REPO_PATTERN.test(repo) || repo === '.' || repo === '..') {
    return {
      ok: false,
      error:
        'The repository name can only use letters, digits, ".", "-" and "_", up to 100 characters.',
    };
  }

  return { ok: true, ref: { owner, repo } };
}

export function formatRepo(ref: RepoRef): string {
  return `${ref.owner}/${ref.repo}`;
}

/**
 * The key used to remember a repository per site: the page's origin
 * (scheme, host and port). All local files share "file://". Returns null for
 * URLs without a usable origin.
 */
export function siteKey(pageUrl: string): string | null {
  let url: URL;
  try {
    url = new URL(pageUrl);
  } catch {
    return null;
  }

  if (url.protocol === 'file:') {
    return 'file://';
  }

  return url.origin === 'null' ? null : url.origin;
}

export const MAX_REMEMBERED_SITES = 100;

/** Stored in storage.local, most recently used first. */
export const RepoBySiteSchema = z
  .array(
    z.strictObject({
      site: z.string().check(z.minLength(1), z.maxLength(300)),
      repo: z.string().check(z.minLength(3), z.maxLength(141)),
    }),
  )
  .check(z.maxLength(MAX_REMEMBERED_SITES));

export type RepoBySite = z.infer<typeof RepoBySiteSchema>;

export const REPO_BY_SITE_STORAGE_KEY = 'repoBySite';

/** Reads the saved list; anything invalid counts as an empty list. */
export function readRepoBySite(raw: unknown): RepoBySite {
  const parsed = RepoBySiteSchema.safeParse(raw);
  return parsed.success ? parsed.data : [];
}

export function getRepoForSite(list: RepoBySite, site: string): string | null {
  return list.find((entry) => entry.site === site)?.repo ?? null;
}

/** Saves the repo for a site, moving it to the front and keeping 100 sites. */
export function setRepoForSite(
  list: RepoBySite,
  site: string,
  repo: string,
): RepoBySite {
  return [{ site, repo }, ...list.filter((entry) => entry.site !== site)].slice(
    0,
    MAX_REMEMBERED_SITES,
  );
}

/**
 * The URL of GitHub's "new issue" page with the title and body filled in.
 * Uses encodeURIComponent, so the length of this string is the real length
 * of the link.
 */
export function newIssueUrl(ref: RepoRef, title: string, body: string): string {
  return (
    `https://github.com/${encodeURIComponent(ref.owner)}/${encodeURIComponent(ref.repo)}/issues/new` +
    `?title=${encodeURIComponent(title)}&body=${encodeURIComponent(body)}`
  );
}
