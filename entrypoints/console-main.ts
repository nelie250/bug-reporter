import {
  createPageEmitter,
  installConsoleCapture,
} from '@/lib/console-capture.ts';

/**
 * Runs in the page's own JavaScript world at document_start, registered at
 * runtime only for sites where the tester turned recording on. It has no
 * extension APIs: it only hands errors to the isolated relay.
 */
export default defineUnlistedScript(() => {
  installConsoleCapture(window, createPageEmitter(window));
});
