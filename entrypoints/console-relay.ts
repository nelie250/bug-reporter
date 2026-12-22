import { browser } from 'wxt/browser';

import { CONSOLE_EVENT_NAME } from '@/lib/console-entry.ts';
import { createConsoleRelay } from '@/lib/console-relay.ts';

/**
 * Runs in the extension's isolated world at document_start, next to
 * console-main.js. Keeps the page's recent errors and gives them to the
 * background when the tester picks an element.
 */
export default defineUnlistedScript(() => {
  const relay = createConsoleRelay(browser.runtime.id);

  window.addEventListener(CONSOLE_EVENT_NAME, (event) => {
    const detail: unknown = Reflect.get(event, 'detail');
    relay.onPageEvent(detail);
  });

  browser.runtime.onMessage.addListener(
    (message: unknown, sender, sendResponse) => {
      const reply = relay.onMessage(message, sender);
      if (reply === null) {
        return false;
      }
      sendResponse(reply);
      return false;
    },
  );
});
