import { describe, expect, it } from 'vitest';

import { DETAIL_KEYS, detailRows } from './detail-rows.ts';
import {
  buildTechnicalDetails,
  parseUserAgent,
  TechnicalDetailsSchema,
} from './details.ts';
import { validMessage } from './test-fixtures.ts';

const CHROME_WINDOWS =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36';

describe('parseUserAgent', () => {
  it.each([
    [CHROME_WINDOWS, 'Chrome 143', 'Windows'],
    [
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36',
      'Chrome 143',
      'macOS',
    ],
    [
      'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36',
      'Chrome 142',
      'Linux',
    ],
    [
      'Mozilla/5.0 (X11; CrOS x86_64 14541.0.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36',
      'Chrome 143',
      'ChromeOS',
    ],
    [
      'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36',
      'Chrome 143',
      'Android',
    ],
    [
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36 Edg/143.0.0.0',
      'Edge 143',
      'Windows',
    ],
    [
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36 OPR/118.0.0.0',
      'Opera 118',
      'Windows',
    ],
  ])('reads %s', (ua, browser, os) => {
    expect(parseUserAgent(ua)).toEqual({ browser, os });
  });

  it('falls back for unknown or empty user agents', () => {
    expect(parseUserAgent('')).toEqual({
      browser: 'Unknown browser',
      os: 'Unknown OS',
    });
  });
});

describe('buildTechnicalDetails', () => {
  const now = new Date('2026-12-22T10:00:00.000Z');

  it('marks console recording as off by default', () => {
    const details = buildTechnicalDetails(validMessage(), 'Chrome/143.0', now);
    expect(details?.consoleRecording).toBe('off');
    expect(details?.consoleErrors).toEqual([]);
  });

  it('keeps the console errors it is given', () => {
    const errors = [
      {
        kind: 'error' as const,
        message: 'boom',
        stack: [],
        at: 1,
        count: 1,
      },
    ];
    const details = buildTechnicalDetails(validMessage(), 'Chrome/143.0', now, {
      recording: 'on',
      errors,
    });
    expect(details?.consoleRecording).toBe('on');
    expect(details?.consoleErrors).toEqual(errors);
    expect(TechnicalDetailsSchema.safeParse(details).success).toBe(true);
  });

  it('combines the message with browser facts and strips query and hash', () => {
    const details = buildTechnicalDetails(validMessage(), CHROME_WINDOWS, now);

    expect(details).toEqual({
      pageUrl: 'https://example.com/cart',
      browser: 'Chrome 143',
      os: 'Windows',
      viewport: { width: 1280, height: 720 },
      devicePixelRatio: 1.25,
      language: 'en-US',
      element: {
        selector: '#save',
        tag: 'button',
        role: 'button',
        rect: { x: 10, y: 20, width: 100, height: 30 },
        pagePosition: { x: 10, y: 420 },
      },
      capturedAt: '2026-12-22T10:00:00.000Z',
      consoleRecording: 'off',
      consoleErrors: [],
    });
    expect(TechnicalDetailsSchema.safeParse(details).success).toBe(true);
  });

  it('returns null for an invalid page URL', () => {
    const message = validMessage();
    message.page.url = 'not a url';
    expect(buildTechnicalDetails(message, CHROME_WINDOWS, now)).toBeNull();
  });
});

describe('detailRows', () => {
  it('gives every row a unique key from DETAIL_KEYS, in order', () => {
    const details = buildTechnicalDetails(
      validMessage(),
      CHROME_WINDOWS,
      new Date(0),
    );
    if (!details) {
      throw new Error('Expected details');
    }

    expect(detailRows(details).map((row) => row.key)).toEqual([...DETAIL_KEYS]);
  });

  it('lists every detail as plain text, without interpreting markup', () => {
    const message = validMessage();
    message.element.selector = '[data-x="<img src=x onerror=alert(1)>"]';
    const details = buildTechnicalDetails(message, CHROME_WINDOWS, new Date(0));
    if (!details) {
      throw new Error('Expected details');
    }

    const rows = detailRows(details);
    const byLabel = new Map(rows.map((row) => [row.label, row.value]));

    expect(byLabel.get('Selector')).toBe(
      '[data-x="<img src=x onerror=alert(1)>"]',
    );
    expect(byLabel.get('Viewport')).toBe('1280 × 720 CSS px');
    expect(byLabel.get('Element position')).toBe(
      '10, 420 in the page (10, 20 in the viewport)',
    );
    expect(byLabel.get('Role')).toBe('button');
  });

  it('shows placeholders for a missing role and language', () => {
    const message = validMessage();
    message.element.role = null;
    message.page.language = '';
    const details = buildTechnicalDetails(message, CHROME_WINDOWS, new Date(0));
    if (!details) {
      throw new Error('Expected details');
    }

    const byLabel = new Map(
      detailRows(details).map((row) => [row.label, row.value]),
    );
    expect(byLabel.get('Role')).toBe('None');
    expect(byLabel.get('Language')).toBe('Unknown');
  });
});
