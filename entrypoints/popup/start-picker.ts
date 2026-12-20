import { browser } from 'wxt/browser';

export async function startPickerInActiveTab(): Promise<void> {
  const [tab] = await browser.tabs.query({ active: true, currentWindow: true });

  if (!tab || typeof tab.id !== 'number') {
    throw new Error('No active tab found.');
  }

  await browser.scripting.executeScript({
    target: { tabId: tab.id },
    files: ['/picker.js'],
  });
}
