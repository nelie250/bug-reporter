import { z } from 'zod/mini';

import {
  RecordingRequestSchema,
  type RecordingResponse,
} from './console-entry.ts';
import { failure } from './messages.ts';
import {
  disableRecording,
  enableRecording,
  type RecordingDeps,
} from './recording.ts';

const RecordingTypeSchema = z.looseObject({
  type: z.enum(['recording-enable', 'recording-disable']),
});

/** True for messages meant for the recording handler, valid or not. */
export function isRecordingMessage(raw: unknown): boolean {
  return RecordingTypeSchema.safeParse(raw).success;
}

/** The parts of `runtime.MessageSender` the handler checks. */
export interface PopupSenderLike {
  id?: string;
  url?: string;
  tab?: unknown;
}

export interface RecordingHandlerOptions {
  extensionId: string;
  /** Full URL of the popup page, such as chrome-extension://id/popup.html. */
  popupUrl: string;
  /** Runs each change after the previous one has finished. */
  run: <T>(task: () => Promise<T>) => Promise<T>;
}

/**
 * Accepts only this extension's popup page: same extension id and the
 * popup's own address. That is enough, because popup.html is not
 * web-accessible: no website and no content script can send a message
 * whose sender URL is this extension's popup.html. Content scripts and
 * other extension pages (such as the report page) cannot turn recording on
 * or off. The page may be in a tab (the end-to-end tests open it that way)
 * or shown as the toolbar popup, which has no tab.
 */
export function isFromPopup(
  sender: PopupSenderLike,
  extensionId: string,
  popupUrl: string,
): boolean {
  if (!extensionId || sender.id !== extensionId) {
    return false;
  }
  if (typeof sender.url !== 'string') {
    return false;
  }
  const url = sender.url.split(/[?#]/)[0];
  return url === popupUrl;
}

/** Handles recording-enable and recording-disable. Never throws. */
export function createRecordingHandler(
  deps: RecordingDeps,
  options: RecordingHandlerOptions,
) {
  return async function handle(
    raw: unknown,
    sender: PopupSenderLike,
  ): Promise<RecordingResponse> {
    if (!isFromPopup(sender, options.extensionId, options.popupUrl)) {
      return failure('Message came from an unknown sender.');
    }

    const parsed = RecordingRequestSchema.safeParse(raw);
    if (!parsed.success) {
      return failure('Bug Reporter received an invalid message.');
    }
    const { type, pattern } = parsed.data;

    try {
      if (type === 'recording-enable') {
        await options.run(() => enableRecording(deps, pattern));
        return { ok: true };
      }
      const result = await options.run(() => disableRecording(deps, pattern));
      return { ok: true, accessRemoved: result.accessRemoved };
    } catch (error) {
      return failure(
        error instanceof Error && error.message
          ? error.message
          : 'Could not change console recording.',
      );
    }
  };
}
