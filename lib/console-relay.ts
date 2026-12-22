import { normalizeEvent, pushEntry } from './console-buffer.ts';
import {
  decodeConsoleEvent,
  GetConsoleErrorsRequestSchema,
  type ConsoleEntry,
  type GetConsoleErrorsResponse,
} from './console-entry.ts';

/** The parts of `runtime.MessageSender` the relay checks. */
export interface RelaySenderLike {
  id?: string;
  tab?: unknown;
}

export interface ConsoleRelay {
  /** Handles the detail of one event from the main-world script. */
  onPageEvent(detail: unknown): void;
  /**
   * Answers a `get-console-errors` request, or returns null for anything
   * else, so the message is ignored.
   */
  onMessage(
    message: unknown,
    sender: RelaySenderLike,
  ): GetConsoleErrorsResponse | null;
}

/**
 * The isolated-world side of console recording. It keeps the latest errors
 * of the page, already validated, redacted and shortened, and hands them
 * only to this extension's background or popup.
 */
export function createConsoleRelay(extensionId: string): ConsoleRelay {
  let buffer: ConsoleEntry[] = [];

  return {
    onPageEvent(detail) {
      // The page can send this event too: treat it as untrusted.
      const raw = decodeConsoleEvent(detail);
      if (raw) {
        buffer = pushEntry(buffer, normalizeEvent(raw));
      }
    },

    onMessage(message, sender) {
      // Only extension pages and the background, which have no tab.
      if (
        !extensionId ||
        sender.id !== extensionId ||
        sender.tab !== undefined
      ) {
        return null;
      }
      if (!GetConsoleErrorsRequestSchema.safeParse(message).success) {
        return null;
      }
      return { errors: [...buffer] };
    },
  };
}
