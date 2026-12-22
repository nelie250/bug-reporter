import { CONSOLE_KIND_LABELS, type ConsoleEntry } from './console-entry.ts';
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

/** Text fields that are cut, all to the same length, when a link is too long. */
type TextField = 'steps' | 'expected' | 'actual';

const TEXT_FIELDS: readonly TextField[] = ['steps', 'expected', 'actual'];

/** What can be named in the "shortened" message. */
export type ShortenableField = TextField | 'consoleErrors';

export const SHORTENED_LABELS: Record<ShortenableField, string> = {
  steps: FIELD_LABELS.steps,
  expected: FIELD_LABELS.expected,
  actual: FIELD_LABELS.actual,
  consoleErrors: 'Console errors',
};

export interface IssueInput {
  repo: RepoRef;
  fields: ReportFields & { severity: Severity };
  details: TechnicalDetails;
  excluded: readonly ExcludableKey[];
  /** Positions in `details.consoleErrors` to leave out. */
  excludedConsole: readonly number[];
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

/**
 * A fenced code block that the text cannot close: the fence is made of more
 * backticks than any run of backticks in the text, and at least three.
 * Nothing inside is rendered as Markdown or HTML.
 */
export function fencedBlock(text: string, info = 'text'): string {
  const longestRun = Math.max(
    0,
    ...Array.from(text.matchAll(/`+/g), (match) => match[0].length),
  );
  const fence = '`'.repeat(Math.max(3, longestRun + 1));
  return `${fence}${info}\n${text}\n${fence}`;
}

/** The text of one console error: message, then stack lines. */
export function consoleErrorText(entry: ConsoleEntry): string {
  return [entry.message, ...entry.stack].join('\n').replace(/\r\n?/g, '\n');
}

export interface BodyOptions {
  /**
   * Maximum characters per text field and per console error; undefined
   * means no limit.
   */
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
  const shortened = new Set<ShortenableField>();
  const shorten = (value: string, field: ShortenableField): string => {
    if (options.cap === undefined) {
      return value;
    }
    const cut = truncateCodePoints(value, options.cap, SHORTENED_MARK);
    if (cut !== value) {
      shortened.add(field);
    }
    return cut;
  };
  const text = (field: TextField): string =>
    shorten(escapeTesterText(input.fields[field]), field);

  const sections: string[] = [];
  for (const field of TEXT_FIELDS) {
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

  const consoleSection = buildConsoleSection(input, (value) =>
    shorten(value, 'consoleErrors'),
  );
  if (consoleSection) {
    sections.push(consoleSection);
  }

  sections.push('_Reported with Bug Reporter._');

  if (shortened.size > 0) {
    sections.unshift(SHORTENED_NOTE);
  }

  const order: ShortenableField[] = [...TEXT_FIELDS, 'consoleErrors'];
  return {
    body: sections.join('\n\n'),
    shortened: order.filter((field) => shortened.has(field)),
  };
}

/** Console errors the tester kept, in their original order. */
export function includedConsoleErrors(
  input: Pick<IssueInput, 'details' | 'excludedConsole'>,
): ConsoleEntry[] {
  return input.details.consoleErrors.filter(
    (_entry, index) => !input.excludedConsole.includes(index),
  );
}

/**
 * The "Console errors" section, or null when recording was off or every
 * error was left out. Each error is in its own fenced block.
 */
function buildConsoleSection(
  input: IssueInput,
  shorten: (text: string) => string,
): string | null {
  if (input.details.consoleRecording === 'off') {
    return null;
  }
  if (input.details.consoleErrors.length === 0) {
    return '## Console errors\n\n_No console errors were recorded._';
  }

  const kept = includedConsoleErrors(input);
  if (kept.length === 0) {
    return null;
  }

  const blocks = kept.map((entry) => {
    const times = entry.count > 1 ? ` (${entry.count} times)` : '';
    return `**${CONSOLE_KIND_LABELS[entry.kind]}**${times}\n\n${fencedBlock(shorten(consoleErrorText(entry)))}`;
  });
  return ['## Console errors', ...blocks].join('\n\n');
}

export type FitResult =
  | { ok: true; url: string; shortened: ShortenableField[] }
  | { ok: false; error: string };

/**
 * Builds the new-issue link. When the encoded link is longer than
 * `maxLength`, Steps, Expected, Actual and each console error are shortened
 * to the largest equal length that fits, and a note is added. Fails when even empty fields do not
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
    ...TEXT_FIELDS.map((field) =>
      codePointLength(escapeTesterText(input.fields[field])),
    ),
    ...includedConsoleErrors(input).map((entry) =>
      codePointLength(consoleErrorText(entry)),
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
