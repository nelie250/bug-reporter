import { browser } from 'wxt/browser';

import {
  createCaptureHandler,
  type MarkedScreenshot,
} from '@/lib/capture-flow.ts';
import { DRAFT_FORM_STORAGE_KEY, DRAFT_STORAGE_KEY } from '@/lib/draft.ts';
import { computeMarkBox, drawMark } from '@/lib/mark.ts';
import type { Rect, Size } from '@/lib/messages.ts';

export default defineBackground(() => {
  const handle = createCaptureHandler({
    extensionId: browser.runtime.id,
    userAgent: navigator.userAgent,
    now: () => Date.now(),
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    newId: () => crypto.randomUUID(),
    getTab: async (tabId) => {
      const tab = await browser.tabs.get(tabId);
      return { active: tab.active, url: tab.url };
    },
    captureVisibleTab: (windowId) =>
      browser.tabs.captureVisibleTab(windowId, { format: 'png' }),
    markScreenshot,
    saveDraft: (draft) =>
      browser.storage.session.set({ [DRAFT_STORAGE_KEY]: draft }),
    clearDraftForm: () =>
      browser.storage.session.remove(DRAFT_FORM_STORAGE_KEY),
    openReport: async (draftId, openerTabId, index) => {
      const url = `${browser.runtime.getURL('/report.html')}?id=${encodeURIComponent(draftId)}`;
      await browser.tabs.create({ url, openerTabId, index });
    },
  });

  browser.runtime.onMessage.addListener(
    (message: unknown, sender, sendResponse) => {
      void handle(message, sender).then(sendResponse);
      // Keep the channel open for the asynchronous response.
      return true;
    },
  );
});

async function markScreenshot(
  pngDataUrl: string,
  viewport: Size,
  rect: Rect,
): Promise<MarkedScreenshot> {
  const blob = await (await fetch(pngDataUrl)).blob();
  const bitmap = await createImageBitmap(blob);
  const image = { width: bitmap.width, height: bitmap.height };

  const canvas = new OffscreenCanvas(image.width, image.height);
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    bitmap.close();
    throw new Error('2D canvas is not available.');
  }

  ctx.drawImage(bitmap, 0, 0);
  bitmap.close();

  const box = computeMarkBox({ rect, viewport, image });
  if (box) {
    drawMark(ctx, box);
  }

  return {
    image,
    mark: box?.rect ?? null,
    encode: async (type) =>
      blobToDataUrl(
        await canvas.convertToBlob(
          type === 'image/jpeg' ? { type, quality: 0.9 } : { type },
        ),
      ),
  };
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Could not read the screenshot.'));
      }
    };
    reader.onerror = () => reject(new Error('Could not read the screenshot.'));
    reader.readAsDataURL(blob);
  });
}
