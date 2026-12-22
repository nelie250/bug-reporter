import { describe, expect, it } from 'vitest';

import {
  describeChromeError,
  getRestriction,
  PDF_VIEWER_EXTENSION_ID,
  type RestrictionKind,
} from './restricted.ts';

describe('getRestriction', () => {
  it.each<[string, RestrictionKind]>([
    ['chrome://settings', 'browser-page'],
    ['chrome://extensions/', 'browser-page'],
    ['chrome-untrusted://print/', 'browser-page'],
    ['devtools://devtools/bundled/inspector.html', 'browser-page'],
    ['edge://settings', 'browser-page'],
    ['about:blank', 'browser-page'],
    ['view-source:https://example.com/', 'browser-page'],
    ['chrome://newtab/', 'new-tab'],
    ['chrome://new-tab-page/', 'new-tab'],
    ['chrome-search://local-ntp/local-ntp.html', 'new-tab'],
    ['https://www.google.com/_/chrome/newtab?ie=UTF-8', 'new-tab'],
    ['https://chromewebstore.google.com/detail/abc', 'web-store'],
    ['https://chromewebstore.google.com/', 'web-store'],
    ['https://chrome.google.com/webstore/category/extensions', 'web-store'],
    ['https://chrome.google.com/webstore', 'web-store'],
    [`chrome-extension://${PDF_VIEWER_EXTENSION_ID}/index.html`, 'pdf'],
    ['https://example.com/files/report.pdf', 'pdf'],
    ['https://example.com/files/REPORT.PDF', 'pdf'],
    ['file:///C:/docs/manual.pdf', 'pdf'],
    [
      'chrome-extension://abcdefghijklmnopabcdefghijklmnop/options.html',
      'extension-page',
    ],
    ['file:///C:/site/index.html', 'file'],
  ])('blocks %s as %s', (url, kind) => {
    const restriction = getRestriction(url);
    expect(restriction?.kind).toBe(kind);
    expect(restriction?.message.length).toBeGreaterThan(0);
  });

  it('allows file:// pages when the tester turned on file access', () => {
    expect(
      getRestriction('file:///C:/site/index.html', { fileAccessAllowed: true }),
    ).toBeNull();
  });

  it.each([
    'https://example.com/',
    'http://localhost:5173/cart',
    'https://chrome.google.com/',
    'https://chrome.google.com/webstorefront',
    'https://example.com/pdf/viewer',
    'https://example.com/report.pdf.html',
    'https://www.google.com/search?q=newtab',
  ])('allows %s', (url) => {
    expect(getRestriction(url)).toBeNull();
  });

  it.each([undefined, '', 'not a url'])(
    'leaves unknown URL %j to the injection',
    (url) => {
      expect(getRestriction(url)).toBeNull();
    },
  );
});

describe('describeChromeError', () => {
  it('recognises the screenshot rate limit', () => {
    const result = describeChromeError(
      new Error(
        'This request exceeds the MAX_CAPTURE_VISIBLE_TAB_CALLS_PER_SECOND quota.',
      ),
      'capture',
    );
    expect(result.kind).toBe('rate-limit');
    expect(result.message).toMatch(/two screenshots per second/);
  });

  it.each([
    "Either the '<all_urls>' or 'activeTab' permission is required.",
    'Cannot access contents of the page. Extension manifest must request permission to access the respective host.',
    'Missing host permission for the tab',
  ])('recognises a lost activeTab grant: %s', (message) => {
    expect(describeChromeError(new Error(message), 'capture').kind).toBe(
      'permission-lost',
    );
  });

  it.each([
    'Cannot access a chrome:// URL',
    'Cannot access a chrome-extension:// URL of different extension',
    'The extensions gallery cannot be scripted.',
    'Cannot access contents of url "chrome://newtab/". Extension manifest must request permission to access this host.',
  ])('recognises a restricted page: %s', (message) => {
    expect(describeChromeError(new Error(message), 'start').kind).toBe(
      'restricted',
    );
  });

  it('recognises a closed tab', () => {
    expect(
      describeChromeError(new Error('No tab with id: 12.'), 'capture').kind,
    ).toBe('tab-closed');
  });

  it('recognises an error page', () => {
    expect(
      describeChromeError(
        new Error('Frame with ID 0 is showing error page'),
        'start',
      ).kind,
    ).toBe('error-page');
  });

  it('keeps unknown errors visible, shortened', () => {
    const result = describeChromeError(new Error('x'.repeat(500)), 'start');
    expect(result.kind).toBe('unknown');
    expect(result.message).toMatch(
      /^Could not start the picker on this page\. Chrome said: x+…$/,
    );
    expect(result.message.length).toBeLessThan(300);
  });

  it('handles non-Error values', () => {
    expect(describeChromeError('Missing host permission', 'capture').kind).toBe(
      'permission-lost',
    );
    expect(describeChromeError(undefined, 'capture')).toEqual({
      kind: 'unknown',
      message: 'Could not take the screenshot.',
    });
  });
});
