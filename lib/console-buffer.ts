import {
  MAX_CONSOLE_ENTRIES,
  MAX_CONSOLE_MESSAGE,
  MAX_REPEAT_COUNT,
  MAX_STACK_LINE,
  MAX_STACK_LINES,
  type ConsoleEntry,
  type RawConsoleEvent,
} from './console-entry.ts';
import { cut } from './console-serialize.ts';
import { redactSecrets } from './redact.ts';

/** A URL in a stack line, with its query string or hash. */
const URL_WITH_QUERY = /(\b[a-z][a-z0-9+.-]*:\/\/[^\s?#()]+)[?#][^\s():]*/gi;

/**
 * Turns an event from the page into an entry the relay can keep: secrets
 * redacted, query strings removed from stack URLs, and every part shortened.
 * Redaction runs before shortening, so a cut cannot hide half a token.
 */
export function normalizeEvent(raw: RawConsoleEvent): ConsoleEntry {
  // Pre-cut to four times the limit to bound the redaction work; the final
  // cut happens after redaction.
  const message = cut(
    redactSecrets(cut(raw.message.trim(), MAX_CONSOLE_MESSAGE * 4)) ||
      '(no message)',
    MAX_CONSOLE_MESSAGE,
  );

  // Compared after redaction: the message is already redacted, so a first
  // stack line that repeats it only matches once redacted too. One more line
  // than needed is read, because that repeated line is then dropped.
  const stack = (raw.stack ?? '')
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '')
    .slice(0, MAX_STACK_LINES + 1)
    .map((line) =>
      cut(
        redactSecrets(
          cut(line, MAX_STACK_LINE * 4).replace(URL_WITH_QUERY, '$1'),
        ),
        MAX_STACK_LINE,
      ),
    )
    .filter((line) => line !== message)
    .slice(0, MAX_STACK_LINES);

  return { kind: raw.kind, message, stack, at: raw.at, count: 1 };
}

/**
 * Adds an entry, keeping only the latest `MAX_CONSOLE_ENTRIES`. An entry
 * equal to the last one (same kind, message and stack) raises its count
 * instead, so an error logged in a loop does not push out the others.
 */
export function pushEntry(
  buffer: readonly ConsoleEntry[],
  entry: ConsoleEntry,
): ConsoleEntry[] {
  const last = buffer.at(-1);
  if (last && sameError(last, entry)) {
    return [
      ...buffer.slice(0, -1),
      {
        ...last,
        at: entry.at,
        count: Math.min(last.count + entry.count, MAX_REPEAT_COUNT),
      },
    ];
  }
  return [...buffer, entry].slice(-MAX_CONSOLE_ENTRIES);
}

function sameError(a: ConsoleEntry, b: ConsoleEntry): boolean {
  return (
    a.kind === b.kind &&
    a.message === b.message &&
    a.stack.length === b.stack.length &&
    a.stack.every((line, index) => line === b.stack[index])
  );
}
