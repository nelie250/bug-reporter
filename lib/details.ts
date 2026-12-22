import { z } from 'zod/mini';

import {
  CONSOLE_RECORDING_STATES,
  ConsoleEntriesSchema,
  type ConsoleEntry,
  type ConsoleRecording,
} from './console-entry.ts';
import {
  RectSchema,
  SizeSchema,
  type ElementPickedMessage,
} from './messages.ts';
import { stripQueryAndHash } from './url.ts';

export const TechnicalDetailsSchema = z.strictObject({
  pageUrl: z.string(),
  browser: z.string(),
  os: z.string(),
  viewport: SizeSchema,
  devicePixelRatio: z.number().check(z.positive()),
  language: z.string(),
  element: z.strictObject({
    selector: z.string(),
    tag: z.string(),
    role: z.nullable(z.string()),
    /** Position and size in CSS pixels, relative to the viewport. */
    rect: RectSchema,
    /** Position in CSS pixels, relative to the top-left of the document. */
    pagePosition: z.strictObject({ x: z.number(), y: z.number() }),
  }),
  capturedAt: z.string(),
  /*
   * Added in M5. Drafts saved by M4 have neither, so both have defaults
   * (AGENTS.md rule 11).
   */
  /** Whether console recording was running on the page when it was picked. */
  consoleRecording: z._default(z.enum(CONSOLE_RECORDING_STATES), 'off'),
  /** Recent errors from the page, oldest first. Already redacted. */
  consoleErrors: z._default(ConsoleEntriesSchema, () => []),
});

export type TechnicalDetails = z.infer<typeof TechnicalDetailsSchema>;

export interface BrowserInfo {
  browser: string;
  os: string;
}

/**
 * Reads the browser name, major version and operating system from a user
 * agent string. Chrome freezes most of the string, so only the major version
 * and the OS family are reliable.
 */
export function parseUserAgent(userAgent: string): BrowserInfo {
  return { browser: parseBrowser(userAgent), os: parseOs(userAgent) };
}

function parseBrowser(ua: string): string {
  const patterns: [string, RegExp][] = [
    ['Edge', /\bEdg\/(\d+)/],
    ['Opera', /\bOPR\/(\d+)/],
    ['Chrome', /\bChrome\/(\d+)/],
  ];

  for (const [name, pattern] of patterns) {
    const version = pattern.exec(ua)?.[1];
    if (version) {
      return `${name} ${version}`;
    }
  }

  return 'Unknown browser';
}

function parseOs(ua: string): string {
  if (/\bWindows NT\b/.test(ua)) {
    return 'Windows';
  }
  if (/\bCrOS\b/.test(ua)) {
    return 'ChromeOS';
  }
  if (/\bAndroid\b/.test(ua)) {
    return 'Android';
  }
  if (/\b(iPhone|iPad)\b/.test(ua)) {
    return 'iOS';
  }
  if (/\bMac OS X\b/.test(ua)) {
    return 'macOS';
  }
  if (/\bLinux\b/.test(ua)) {
    return 'Linux';
  }
  return 'Unknown OS';
}

/**
 * Combines the content script's message with facts from the background into
 * the details stored in a report. Returns null when the page URL is not a
 * valid absolute URL. Query string and hash are removed.
 */
export interface ConsoleCapture {
  recording: ConsoleRecording;
  errors: ConsoleEntry[];
}

export function buildTechnicalDetails(
  message: ElementPickedMessage,
  userAgent: string,
  now: Date,
  console: ConsoleCapture = { recording: 'off', errors: [] },
): TechnicalDetails | null {
  const pageUrl = stripQueryAndHash(message.page.url);
  if (pageUrl === null) {
    return null;
  }

  const { browser, os } = parseUserAgent(userAgent);
  const { element, page } = message;

  return {
    pageUrl,
    browser,
    os,
    viewport: page.viewport,
    devicePixelRatio: page.devicePixelRatio,
    language: page.language,
    element: {
      selector: element.selector,
      tag: element.tag,
      role: element.role,
      rect: element.rect,
      pagePosition: {
        x: element.rect.x + element.scroll.x,
        y: element.rect.y + element.scroll.y,
      },
    },
    capturedAt: now.toISOString(),
    consoleRecording: console.recording,
    consoleErrors: console.errors,
  };
}
