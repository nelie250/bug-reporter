import { browser } from 'wxt/browser';

import {
  createCaptureHandler,
  type MarkedScreenshot,
} from '@/lib/capture-flow.ts';
import type { GetConsoleErrorsRequest } from '@/lib/console-entry.ts';
import { DRAFT_FORM_STORAGE_KEY, DRAFT_STORAGE_KEY } from '@/lib/draft.ts';
import { computeMarkBox, drawMark } from '@/lib/mark.ts';
import type { Rect, Size } from '@/lib/messages.ts';
import {
  createRecordingHandler,
  isRecordingMessage,
} from '@/lib/recording-messages.ts';
import { syncRecording, type RecordingDeps } from '@/lib/recording.ts';
import { createSerialQueue } from '@/lib/serial-queue.ts';

const recordingDeps: RecordingDeps = {
  getGrantedOrigins: async () =>
    (await browser.permissions.getAll()).origins ?? [],
  getRegisteredIds: async () =>
    (await browser.scripting.getRegisteredContentScripts()).map(
      (script) => script.id,
    ),
  register: (scripts) => browser.scripting.registerContentScripts(scripts),
  unregister: (ids) => browser.scripting.unregisterContentScripts({ ids }),
  removeOrigin: (pattern) => browser.permissions.remove({ origins: [pattern] }),
};

export default defineBackground(() => {
  // Every change to registered scripts goes through this queue.
  const run = createSerialQueue();
  const sync = (): void => {
    void run(() => syncRecording(recordingDeps)).catch((error: unknown) => {
      console.error('Bug Reporter could not update console recording.', error);
    });
  };

  // Access granted in the popup or in chrome://extensions, access removed,
  // browser start, install and update. Only exact sites get scripts.
  browser.permissions.onAdded.addListener(sync);
  browser.permissions.onRemoved.addListener(sync);
  browser.runtime.onStartup.addListener(sync);
  browser.runtime.onInstalled.addListener(sync);

  const handleRecording = createRecordingHandler(recordingDeps, {
    extensionId: browser.runtime.id,
    popupUrl: browser.runtime.getURL('/popup.html'),
    run,
  });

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
    getConsoleErrors: (tabId) => {
      const request: GetConsoleErrorsRequest = { type: 'get-console-errors' };
      return browser.tabs.sendMessage(tabId, request, { frameId: 0 });
    },
  });

  browser.runtime.onMessage.addListener(
    (message: unknown, sender, sendResponse) => {
      const reply = isRecordingMessage(message)
        ? handleRecording(message, sender)
        : handle(message, sender);
      void reply.then(sendResponse);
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
