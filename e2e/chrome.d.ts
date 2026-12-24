import type { WxtBrowser } from 'wxt/browser';

declare global {
  /**
   * The extension API inside `serviceWorker.evaluate(...)`. Declared only for
   * the end-to-end tests: extension code imports `browser` from wxt/browser.
   */
  var chrome: WxtBrowser;
}
