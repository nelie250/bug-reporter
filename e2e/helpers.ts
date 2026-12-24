import type { BrowserContext, Page, Worker } from '@playwright/test';

import { expect } from './fixtures.ts';

/** The site pattern for the demo server, such as http://127.0.0.1:51234/*. */
export function sitePattern(demoUrl: string): string {
  return `${new URL(demoUrl).origin}/*`;
}

/**
 * Sends a recording request from the extension's own popup page, which is
 * the only sender the background accepts. This replaces the popup's toggle,
 * whose permission prompt automation cannot answer.
 */
export async function setRecording(
  context: BrowserContext,
  extensionId: string,
  demoUrl: string,
  on: boolean,
): Promise<void> {
  const popup = await context.newPage();
  await popup.goto(`chrome-extension://${extensionId}/popup.html`);
  const reply: unknown = await popup.evaluate(
    async (request): Promise<unknown> => chrome.runtime.sendMessage(request),
    {
      type: on ? 'recording-enable' : 'recording-disable',
      pattern: sitePattern(demoUrl),
    },
  );
  expect(reply).toEqual({ ok: true, ...(on ? {} : { accessRemoved: false }) });
  await popup.close();
}

/** Opens the demo page and puts it in front, as the picker requires. */
export async function openDemo(
  context: BrowserContext,
  demoUrl: string,
): Promise<Page> {
  const page = await context.newPage();
  await page.goto(demoUrl);
  await page.bringToFront();
  return page;
}

/**
 * Starts the picker in the demo tab with the same call the popup makes.
 * The popup's own button needs the activeTab grant of a real toolbar click,
 * which automation cannot give; the test build has host access instead.
 */
export async function startPicker(
  serviceWorker: Worker,
  page: Page,
  demoUrl: string,
): Promise<void> {
  await serviceWorker.evaluate(async (pattern) => {
    const [tab] = await chrome.tabs.query({ url: pattern });
    if (typeof tab?.id !== 'number') {
      throw new Error('The demo tab was not found.');
    }
    await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      files: ['/picker.js'],
    });
  }, sitePattern(demoUrl));
  await expect(page.locator('[data-bug-reporter="picker"]')).toBeAttached();
}

/** Picks an element and returns the report tab that opens. */
export async function pickAndOpenReport(
  context: BrowserContext,
  page: Page,
  extensionId: string,
  selector: string,
): Promise<Page> {
  const reportUrl = `chrome-extension://${extensionId}/report.html`;
  const reportOpened = context.waitForEvent('page', (opened) =>
    opened.url().startsWith(reportUrl),
  );
  await clickThroughOverlay(page, selector);
  const report = await reportOpened;
  await report.waitForLoadState();
  await report.bringToFront();
  return report;
}

/**
 * Moves the real mouse to the centre of an element. The picker's overlay
 * covers the page on purpose, so Playwright's own hover and click, which
 * check that nothing covers the element, would refuse.
 */
export async function moveMouseTo(page: Page, selector: string): Promise<void> {
  const target = page.locator(selector);
  // Scrolling does not check what covers the element, so it still works
  // under the overlay.
  await target.scrollIntoViewIfNeeded();
  const box = await target.boundingBox();
  if (!box) {
    throw new Error(`${selector} is not visible.`);
  }
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, {
    steps: 5,
  });
}

export async function clickThroughOverlay(
  page: Page,
  selector: string,
): Promise<void> {
  await moveMouseTo(page, selector);
  await page.mouse.down();
  await page.mouse.up();
}

/** The decoded `title` and `body` of a GitHub new-issue URL. */
export function issueFields(url: string): { title: string; body: string } {
  const params = new URL(url).searchParams;
  return { title: params.get('title') ?? '', body: params.get('body') ?? '' };
}

/**
 * The address of the GitHub tab the extension opened, read from the tab
 * itself. The tab never loads (see BLOCK_GITHUB in fixtures.ts), so its
 * `pendingUrl` or `url` is the new-issue link exactly as the extension built
 * it.
 */
export async function openedIssueUrl(
  serviceWorker: Worker,
  repo: string,
): Promise<string> {
  const prefix = `https://github.com/${repo}/issues/new?`;
  let found = '';
  await expect
    .poll(async () => {
      found = await serviceWorker.evaluate(async (start) => {
        const tabs = await chrome.tabs.query({});
        for (const tab of tabs) {
          for (const url of [tab.pendingUrl, tab.url]) {
            if (url?.startsWith(start)) {
              return url;
            }
          }
        }
        return '';
      }, prefix);
      return found;
    })
    .not.toBe('');
  return found;
}
