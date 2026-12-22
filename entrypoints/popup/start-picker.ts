import { browser } from 'wxt/browser';

import { describeChromeError, getRestriction } from '@/lib/restricted.ts';

export async function startPickerInActiveTab(): Promise<void> {
  const [tab] = await browser.tabs.query({ active: true, currentWindow: true });

  if (!tab || typeof tab.id !== 'number') {
    throw new Error('No active tab found.');
  }

  const fileAccessAllowed = await browser.extension
    .isAllowedFileSchemeAccess()
    .catch(() => false);
  const restriction = getRestriction(tab.url, { fileAccessAllowed });

  if (restriction) {
    throw new Error(restriction.message);
  }

  try {
    await browser.scripting.executeScript({
      target: { tabId: tab.id },
      files: ['/picker.js'],
    });
  } catch (error) {
    throw new Error(describeChromeError(error, 'start').message, {
      cause: error,
    });
  }
}
