import { join, resolve } from 'node:path';

import { expect, test } from './fixtures.ts';
import {
  moveMouseTo,
  openDemo,
  pickAndOpenReport,
  setRecording,
  startPicker,
} from './helpers.ts';

/**
 * Makes the README images from the demo page only. Not part of `pnpm e2e`;
 * run `pnpm screenshot:readme` when the UI changes.
 */
const IMAGES = resolve(import.meta.dirname, '..', 'docs', 'images');

test('README screenshots', async ({
  context,
  serviceWorker,
  extensionId,
  demoUrl,
}) => {
  await setRecording(context, extensionId, demoUrl, true);
  const page = await openDemo(context, demoUrl);
  await page.locator('#place-order').click();
  await page.locator('#rejection-button').click();

  // The picker outlining the broken button.
  await startPicker(serviceWorker, page, demoUrl);
  await moveMouseTo(page, '#place-order');
  await page.mouse.move(0, 0);
  await moveMouseTo(page, '#place-order');
  await page.waitForTimeout(300);
  const section = await page
    .locator('section', { has: page.locator('#place-order') })
    .boundingBox();
  if (!section) {
    throw new Error('The checkout section is not visible.');
  }
  await page.screenshot({
    path: join(IMAGES, 'picker.png'),
    clip: {
      x: section.x - 16,
      y: section.y - 16,
      width: section.width + 32,
      height: section.height + 32,
    },
  });

  const report = await pickAndOpenReport(
    context,
    page,
    extensionId,
    '#place-order',
  );
  await report.getByLabel('GitHub repository').fill('octo-org/shop');
  await report
    .getByLabel('Title')
    .fill('Place order throws instead of placing the order');
  await report
    .getByLabel('Steps to reproduce')
    .fill('1. Open the checkout page\n2. Click Place order');
  await report.getByLabel('Expected result').fill('The order is placed.');
  await report
    .getByLabel('Actual result')
    .fill('Nothing happens and an error is logged.');
  await report.getByLabel('High').check();
  await report.evaluate(() => {
    window.scrollTo(0, 0);
  });
  await report.screenshot({ path: join(IMAGES, 'report.png') });

  const consoleSection = report.locator('section.console');
  await expect(consoleSection).toContainText('Console errors (3)');
  await consoleSection.screenshot({ path: join(IMAGES, 'console-errors.png') });
});
