import { GetConsoleErrorsResponseSchema } from './console-entry.ts';
import { buildTechnicalDetails, type ConsoleCapture } from './details.ts';
import {
  checkScreenshotSize,
  captureDelayMs,
  DraftSchema,
  type Draft,
} from './draft.ts';
import {
  ElementPickedMessageSchema,
  failure,
  type PickResponse,
  type Rect,
  type Size,
} from './messages.ts';
import { describeChromeError } from './restricted.ts';
import { checkSender, type SenderLike } from './sender.ts';
import { isSamePage } from './url.ts';

export interface CurrentTab {
  active: boolean;
  /** Undefined when the extension has lost access to the tab. */
  url: string | undefined;
}

export interface MarkedScreenshot {
  image: Size;
  mark: Rect | null;
  encode(type: 'image/png' | 'image/jpeg'): Promise<string>;
}

/** Everything the flow needs from the browser, injected for testing. */
export interface CaptureDeps {
  extensionId: string;
  userAgent: string;
  now(): number;
  sleep(ms: number): Promise<void>;
  newId(): string;
  getTab(tabId: number): Promise<CurrentTab>;
  captureVisibleTab(windowId: number): Promise<string>;
  markScreenshot(
    pngDataUrl: string,
    viewport: Size,
    rect: Rect,
  ): Promise<MarkedScreenshot>;
  saveDraft(draft: Draft): Promise<void>;
  /** Removes the previous report's form text, so a new capture starts fresh. */
  clearDraftForm(): Promise<void>;
  /**
   * Asks the console relay in the tab's top frame for its errors. Rejects
   * when no relay is running there, meaning recording is off.
   */
  getConsoleErrors(tabId: number): Promise<unknown>;
  openReport(
    draftId: string,
    openerTabId: number,
    index: number,
  ): Promise<void>;
}

export const RATE_LIMIT_RETRY_MS = 1000;

const RECORDING_OFF: ConsoleCapture = { recording: 'off', errors: [] };

/**
 * Reads the relay's reply. Any valid reply means recording was running; an
 * invalid one counts as off, so the report never holds unchecked data.
 */
export function readConsoleReply(reply: unknown): ConsoleCapture {
  const parsed = GetConsoleErrorsResponseSchema.safeParse(reply);
  return parsed.success
    ? { recording: 'on', errors: parsed.data.errors }
    : RECORDING_OFF;
}

/**
 * Handles one `element-picked` message from start to finish. Never throws:
 * every failure becomes a `{ ok: false, error }` response with a message the
 * tester can act on.
 */
export function createCaptureHandler(deps: CaptureDeps) {
  let lastCaptureAt: number | null = null;
  let busy = false;

  const capture = async (windowId: number): Promise<string> => {
    const wait = captureDelayMs(lastCaptureAt, deps.now());
    if (wait > 0) {
      await deps.sleep(wait);
    }

    lastCaptureAt = deps.now();
    return deps.captureVisibleTab(windowId);
  };

  return async function handle(
    raw: unknown,
    senderLike: SenderLike,
  ): Promise<PickResponse> {
    const senderCheck = checkSender(senderLike, deps.extensionId);
    if (!senderCheck.ok) {
      return failure(senderCheck.error);
    }
    const sender = senderCheck.sender;

    const parsed = ElementPickedMessageSchema.safeParse(raw);
    if (!parsed.success) {
      return failure('Bug Reporter received an invalid message.');
    }
    const message = parsed.data;

    const details = buildTechnicalDetails(
      message,
      deps.userAgent,
      new Date(deps.now()),
    );
    if (!details) {
      return failure('The page address is not valid.');
    }

    if (busy) {
      return failure(
        'Bug Reporter is still taking the previous screenshot. Try again in a moment.',
      );
    }
    busy = true;

    try {
      const tabError = await checkTabStillShowsPage(deps, sender);
      if (tabError) {
        return failure(tabError);
      }

      let png: string;
      try {
        png = await capture(sender.windowId);
      } catch (error) {
        const described = describeChromeError(error, 'capture');
        if (described.kind !== 'rate-limit') {
          return failure(described.message);
        }

        await deps.sleep(RATE_LIMIT_RETRY_MS);
        const retryTabError = await checkTabStillShowsPage(deps, sender);
        if (retryTabError) {
          return failure(retryTabError);
        }

        try {
          png = await capture(sender.windowId);
        } catch (retryError) {
          return failure(describeChromeError(retryError, 'capture').message);
        }
      }

      // After the screenshot, which is the time-sensitive part. A missing
      // relay only means recording is off: it never fails the capture.
      const consoleCapture = await deps
        .getConsoleErrors(sender.tabId)
        .then(readConsoleReply, () => RECORDING_OFF);

      let marked: MarkedScreenshot;
      try {
        marked = await deps.markScreenshot(
          png,
          message.page.viewport,
          message.element.rect,
        );
      } catch {
        return failure('Could not mark the element on the screenshot.');
      }

      const screenshot = await encodeWithinLimit(marked);
      if (!screenshot.ok) {
        return failure(screenshot.error);
      }

      const draft: Draft = {
        id: deps.newId(),
        createdAt: deps.now(),
        screenshot: screenshot.dataUrl,
        mark: marked.mark,
        image: marked.image,
        details: {
          ...details,
          consoleRecording: consoleCapture.recording,
          consoleErrors: consoleCapture.errors,
        },
      };

      const validDraft = DraftSchema.safeParse(draft);
      if (!validDraft.success) {
        return failure('The captured report was not valid.');
      }

      try {
        await deps.saveDraft(validDraft.data);
      } catch {
        return failure(
          'Could not keep the screenshot in temporary storage, probably because it is too large. Make the browser window smaller and try again.',
        );
      }

      // Best effort: a leftover form is ignored anyway, because its draft id
      // no longer matches the new capture.
      await deps.clearDraftForm().catch(() => undefined);

      try {
        await deps.openReport(draft.id, sender.tabId, sender.tabIndex + 1);
      } catch {
        return failure('Could not open the report tab.');
      }

      return { ok: true };
    } catch (error) {
      return failure(describeChromeError(error, 'capture').message);
    } finally {
      busy = false;
    }
  };
}

async function checkTabStillShowsPage(
  deps: CaptureDeps,
  sender: { tabId: number; url: string },
): Promise<string | null> {
  let tab: CurrentTab;
  try {
    tab = await deps.getTab(sender.tabId);
  } catch (error) {
    return describeChromeError(error, 'capture').message;
  }

  if (!tab.active) {
    return 'The tab is no longer in front, so it cannot be captured. Switch back to it and pick the element again.';
  }

  if (tab.url === undefined) {
    return describeChromeError(new Error('activeTab'), 'capture').message;
  }

  if (!isSamePage(tab.url, sender.url)) {
    return 'The page changed before the screenshot was taken. Open Bug Reporter again and pick the element.';
  }

  return null;
}

type EncodeResult =
  { ok: true; dataUrl: string } | { ok: false; error: string };

/** PNG keeps text sharp; fall back to JPEG only when PNG is too big. */
async function encodeWithinLimit(
  marked: MarkedScreenshot,
): Promise<EncodeResult> {
  try {
    const png = await marked.encode('image/png');
    if (checkScreenshotSize(png).ok) {
      return { ok: true, dataUrl: png };
    }

    const jpeg = await marked.encode('image/jpeg');
    const check = checkScreenshotSize(jpeg);
    return check.ok ? { ok: true, dataUrl: jpeg } : check;
  } catch {
    return { ok: false, error: 'Could not encode the screenshot.' };
  }
}
