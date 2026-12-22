import type { TechnicalDetails } from './details.ts';
import { detailRows, type ExcludableKey } from './detail-rows.ts';
import { newIssueUrl, type RepoRef } from './github.ts';
import {
  FIELD_LABELS,
  SEVERITY_LABELS,
  type ReportFields,
  type Severity,
} from './report-form.ts';

/**
 * GitHub answers "414 URI Too Long" past an unpublished server limit. 8,000
 * characters of the encoded link is a cautious guess below common 8 KB
 * limits.
 */
export const MAX_ISSUE_URL_LENGTH = 8000;

/** Longest page-derived value placed in the issue, in characters. */
export const MAX_DETAIL_VALUE_LENGTH = 300;

export const SHORTENED_MARK = '… (shortened)';

export const SHORTENED_NOTE =
  '> **Note:** This report was shortened to fit in a GitHub link. Text ending in “… (shortened)” was cut.';

export type ShortenableField = 'steps' | 'expected' | 'actual';

const SHORTENABLE: readonly ShortenableField[] = [
  'steps',
  'expected',
  'actual',
];

export interface IssueInput {
  repo: RepoRef;
  fields: ReportFields & { severity: Severity };
  details: TechnicalDetails;
  excluded: readonly ExcludableKey[];
}

/**
 * Makes text the tester wrote safe to embed while keeping their Markdown:
 * "<" becomes "&lt;" so no HTML (comments, <details>, <img>) is created, and
 * links to javascript:, vbscript: or data: URLs are broken apart.
 */
export function escapeTesterText(text: string): string {
  return text
    .replace(/\r\n?/g, '\n')
    .trim()
    .replace(/</g, '&lt;')
    .replace(/\]\(\s*(?=(?:javascript|vbscript|data):)/gi, ']\\(')
    .replace(
      /^( {0,3})\[([^\]\n]+)\]:(?=\s*(?:javascript|vbscript|data):)/gim,
      '$1\\[$2]:',
    );
}

/**
 * Puts a value that came from the page inside inline code, so it cannot add
 * links, mentions, headings or HTML. Safe inside a table cell: newlines
 * become spaces and pipes are escaped.
 */
export function inlineCode(value: string): string {
  let text = truncateCodePoints(
    value.replace(/[\r\n]+/g, ' '),
    MAX_DETAIL_VALUE_LENGTH,
    '…',
  );
  if (text.trim() === '') {
    return '_none_';
  }

  const longestRun = Math.max(
    0,
    ...Array.from(text.matchAll(/`+/g), (match) => match[0].length),
  );
  const fence = '`'.repeat(longestRun + 1);
  if (text.startsWith('`') || text.endsWith('`')) {
    text = ` ${text} `;
  }

  return `${fence}${text}${fence}`.replace(/\|/g, '\\|');
}

export interface BodyOptions {
  /** Maximum characters per shortenable field; undefined means no limit. */
  cap?: number;
}

export interface BuiltBody {
  body: string;
  shortened: ShortenableField[];
}

export function buildIssueBody(
  input: IssueInput,
  options: BodyOptions = {},
): BuiltBody {
  const shortened: ShortenableField[] = [];
  const text = (field: ShortenableField): string => {
    const escaped = escapeTesterText(input.fields[field]);
    if (options.cap === undefined) {
      return escaped;
    }
    const cut = truncateCodePoints(escaped, options.cap, SHORTENED_MARK);
    if (cut !== escaped) {
      shortened.push(field);
    }
    return cut;
  };

  const sections: string[] = [];
  for (const field of SHORTENABLE) {
    sections.push(`## ${FIELD_LABELS[field]}\n\n${text(field)}`);
  }
  sections.push(`## Severity\n\n${SEVERITY_LABELS[input.fields.severity]}`);

  if (!input.excluded.includes('screenshot')) {
    sections.push(
      '## Screenshot\n\n_Paste the screenshot here: it was copied to your clipboard._',
    );
  }

  const rows = detailRows(input.details).filter(
    (row) => !input.excluded.includes(row.key),
  );
  if (rows.length > 0) {
    sections.push(
      [
        '## Technical details',
        '',
        '| Detail | Value |',
        '| --- | --- |',
        ...rows.map((row) => `| ${row.label} | ${inlineCode(row.value)} |`),
      ].join('\n'),
    );
  }

  sections.push('_Reported with Bug Reporter._');

  if (shortened.length > 0) {
    sections.unshift(SHORTENED_NOTE);
  }

  return { body: sections.join('\n\n'), shortened };
}

export type FitResult =
  | { ok: true; url: string; shortened: ShortenableField[] }
  | { ok: false; error: string };

/**
 * Builds the new-issue link. When the encoded link is longer than
 * `maxLength`, Steps, Expected and Actual are shortened to the largest equal
 * length that fits, and a note is added. Fails when even empty fields do not
 * fit, instead of producing a link GitHub would reject.
 */
export function fitIssue(
  input: IssueInput,
  maxLength: number = MAX_ISSUE_URL_LENGTH,
): FitResult {
  const title = input.fields.title.trim();
  const urlFor = (cap?: number): { url: string; built: BuiltBody } => {
    const built = buildIssueBody(input, cap === undefined ? {} : { cap });
    return { url: newIssueUrl(input.repo, title, built.body), built };
  };

  const full = urlFor();
  if (full.url.length <= maxLength) {
    return { ok: true, url: full.url, shortened: [] };
  }

  if (urlFor(0).url.length > maxLength) {
    return {
      ok: false,
      error:
        'This report is too long for a GitHub link, even with the text fields cut. Shorten the title or untick some technical details, then try again.',
    };
  }

  // Largest cap that fits: cap 0 fits, the longest field length does not.
  let low = 0;
  let high = Math.max(
    ...SHORTENABLE.map((field) =>
      codePointLength(escapeTesterText(input.fields[field])),
    ),
  );
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    if (urlFor(mid).url.length <= maxLength) {
      low = mid;
    } else {
      high = mid - 1;
    }
  }

  const fitted = urlFor(low);
  return { ok: true, url: fitted.url, shortened: fitted.built.shortened };
}

function codePointLength(text: string): number {
  return Array.from(text).length;
}

/**
 * Cuts text to `max` code points (never splitting an emoji's surrogate pair,
 * which encodeURIComponent would reject) and appends `mark` when cut.
 */
function truncateCodePoints(text: string, max: number, mark: string): string {
  const points = Array.from(text);
  if (points.length <= max) {
    return text;
  }
  return `${points.slice(0, max).join('').trimEnd()}${mark}`;
}
