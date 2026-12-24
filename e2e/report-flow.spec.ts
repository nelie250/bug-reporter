import { expect, test } from './fixtures.ts';
import {
  issueFields,
  moveMouseTo,
  openedIssueUrl,
  openDemo,
  pickAndOpenReport,
  setRecording,
  startPicker,
} from './helpers.ts';

const REPO = 'octo-org/shop';
const TITLE = 'Place order throws instead of placing the order';

test('reports the broken checkout button as a GitHub issue, with console errors', async ({
  context,
  serviceWorker,
  extensionId,
  demoUrl,
}) => {
  await setRecording(context, extensionId, demoUrl, true);
  // Opened after recording was turned on, so the scripts run at load.
  const page = await openDemo(context, demoUrl);

  // The bug: a console.error, then an uncaught TypeError. Plus a rejection.
  await page.locator('#place-order').click();
  await page.locator('#rejection-button').click();
  await expect(page.locator('#error-status')).toHaveText(
    'Page error handlers ran: error 1, unhandledrejection 1',
  );

  await startPicker(serviceWorker, page, demoUrl);
  const report = await pickAndOpenReport(
    context,
    page,
    extensionId,
    '#place-order',
  );

  // Screenshot and technical details.
  const screenshot = report.getByRole('img', {
    name: /Screenshot of the visible page/,
  });
  await expect(screenshot).toBeVisible();
  expect(
    await screenshot.evaluate((image) =>
      image instanceof HTMLImageElement ? image.naturalWidth : 0,
    ),
  ).toBeGreaterThan(0);
  await expect(report.locator('#value-pageUrl')).toHaveText(demoUrl);
  await expect(report.locator('#value-selector')).toHaveText('#place-order');

  // Console errors: recorded, redacted, each with its own toggle.
  await expect(
    report.getByRole('heading', { name: 'Console errors (3)' }),
  ).toBeVisible();
  await expect(report.locator('#console-text-0')).toContainText(
    'Checkout failed for [email]: HTTP 500',
  );
  await expect(report.locator('#console-text-1')).toContainText(
    "TypeError: Cannot read properties of undefined (reading 'total')",
  );
  await expect(report.locator('#console-text-2')).toContainText(
    'Error: Request failed: Bearer [redacted]',
  );
  await expect(report.locator('body')).not.toContainText('ada@example.com');
  await expect(report.locator('body')).not.toContainText('demo-secret-123');

  // Fill in the form and create the issue.
  await report.getByLabel('GitHub repository').fill(REPO);
  await report.getByLabel('Title').fill(TITLE);
  await report
    .getByLabel('Steps to reproduce')
    .fill('1. Open the demo page\n2. Click Place order');
  await report.getByLabel('Expected result').fill('The order is placed.');
  await report
    .getByLabel('Actual result')
    .fill('Nothing happens and an error is logged.');
  await report.getByLabel('High').check();

  await report.getByRole('button', { name: 'Create issue' }).click();
  const issueUrl = await openedIssueUrl(serviceWorker, REPO);

  const { title, body } = issueFields(issueUrl);
  expect(title).toBe(TITLE);
  expect(body).toContain(
    '## Steps to reproduce\n\n1. Open the demo page\n2. Click Place order',
  );
  expect(body).toContain('## Severity\n\nHigh');
  expect(body).toContain('## Technical details');
  expect(body).toContain('#place-order');
  expect(body).toContain('## Console errors');
  expect(body).toMatch(/```+text\nCheckout failed for \[email\]: HTTP 500/);
  expect(body).toContain('_Reported with Bug Reporter._');
  expect(body).not.toContain('ada@example.com');
  expect(body).not.toContain('demo-secret-123');
  expect(body).not.toContain('Bearer abc');

  await expect(report.getByText('GitHub opened in a new tab')).toBeVisible();

  // GitHub itself was never loaded: no page shows GitHub's own content.
  for (const opened of context.pages()) {
    expect(await opened.content()).not.toMatch(/github\.githubassets\.com/);
  }
});

test('Escape cancels the picker and leaves no trace on the page', async ({
  context,
  serviceWorker,
  demoUrl,
}) => {
  const page = await openDemo(context, demoUrl);
  const before = await page.evaluate(() => document.documentElement.outerHTML);

  await startPicker(serviceWorker, page, demoUrl);
  await moveMouseTo(page, '#click-button');
  await page.keyboard.press('Escape');

  await expect(page.locator('[data-bug-reporter]')).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.outerHTML)).toBe(
    before,
  );

  // The page's own click handlers work again.
  await page.locator('#click-button').click();
  await expect(page.locator('#page-status')).toContainText('button 1');
});

test('after recording is turned off, reports say recording was off', async ({
  context,
  serviceWorker,
  extensionId,
  demoUrl,
}) => {
  await setRecording(context, extensionId, demoUrl, true);
  await setRecording(context, extensionId, demoUrl, false);
  const page = await openDemo(context, demoUrl);

  await page.locator('#place-order').click();
  await startPicker(serviceWorker, page, demoUrl);
  const report = await pickAndOpenReport(
    context,
    page,
    extensionId,
    '#place-order',
  );

  await expect(
    report.getByRole('heading', { name: 'Console errors', exact: true }),
  ).toBeVisible();
  await expect(report.getByText(/Console recording was off/)).toBeVisible();
  await expect(report.locator('[id^="console-text-"]')).toHaveCount(0);
});
