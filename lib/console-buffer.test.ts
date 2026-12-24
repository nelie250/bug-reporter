import { describe, expect, it } from 'vitest';

import { normalizeEvent, pushEntry } from './console-buffer.ts';
import {
  ConsoleEntrySchema,
  MAX_CONSOLE_ENTRIES,
  MAX_CONSOLE_MESSAGE,
  MAX_REPEAT_COUNT,
  MAX_STACK_LINE,
  MAX_STACK_LINES,
  type ConsoleEntry,
  type RawConsoleEvent,
} from './console-entry.ts';
import { REDACTED, REDACTED_EMAIL } from './redact.ts';

function raw(change: Partial<RawConsoleEvent> = {}): RawConsoleEvent {
  return {
    kind: 'error',
    message: 'TypeError: total is undefined',
    stack:
      'TypeError: total is undefined\n    at Cart.save (https://shop.example/app.js:10:5)',
    at: 1000,
    ...change,
  };
}

function entry(message: string, at = 1): ConsoleEntry {
  return { kind: 'console.error', message, stack: [], at, count: 1 };
}

describe('normalizeEvent', () => {
  it('keeps the message and stack lines, without the repeated first line', () => {
    expect(normalizeEvent(raw())).toEqual({
      kind: 'error',
      message: 'TypeError: total is undefined',
      stack: ['at Cart.save (https://shop.example/app.js:10:5)'],
      at: 1000,
      count: 1,
    });
  });

  it('drops the repeated first line when it held a secret', () => {
    const normalized = normalizeEvent(
      raw({
        kind: 'unhandledrejection',
        message: 'Error: Request failed: Bearer abc.def.ghi',
        stack:
          'Error: Request failed: Bearer abc.def.ghi\n    at send (https://shop.example/app.js:3:9)',
      }),
    );
    expect(normalized.message).toBe(
      `Error: Request failed: Bearer ${REDACTED}`,
    );
    expect(normalized.stack).toEqual([
      'at send (https://shop.example/app.js:3:9)',
    ]);
  });

  it(`still keeps ${MAX_STACK_LINES} lines after dropping the repeated one`, () => {
    const lines = Array.from(
      { length: 30 },
      (_, index) => `at f${index} (a.js)`,
    );
    const normalized = normalizeEvent(
      raw({ stack: ['TypeError: total is undefined', ...lines].join('\n') }),
    );
    expect(normalized.stack).toEqual(lines.slice(0, MAX_STACK_LINES));
  });

  it('redacts secrets and emails in the message and the stack', () => {
    const normalized = normalizeEvent(
      raw({
        message: 'Login failed for ann@shop.example with token=abc123',
        stack: 'at login (https://shop.example/app.js?api_key=zzz:1:1)',
      }),
    );
    expect(normalized.message).toBe(
      `Login failed for ${REDACTED_EMAIL} with token=${REDACTED}`,
    );
    expect(normalized.stack).toEqual([
      'at login (https://shop.example/app.js:1:1)',
    ]);
  });

  it('removes query strings and hashes from URLs in the stack', () => {
    const normalized = normalizeEvent(
      raw({
        stack:
          'at a (https://shop.example/app.js?v=3&user=42:10:5)\n' +
          'at b (https://shop.example/page#section:1:2)',
      }),
    );
    expect(normalized.stack).toEqual([
      'at a (https://shop.example/app.js:10:5)',
      'at b (https://shop.example/page:1:2)',
    ]);
  });

  it(`keeps at most ${MAX_STACK_LINES} stack lines of ${MAX_STACK_LINE} characters`, () => {
    const stack = Array.from(
      { length: 30 },
      (_, index) => `at f${index} (${'x'.repeat(500)})`,
    ).join('\n');
    const normalized = normalizeEvent(raw({ stack }));
    expect(normalized.stack).toHaveLength(MAX_STACK_LINES);
    expect(
      normalized.stack.every((line) => line.length <= MAX_STACK_LINE),
    ).toBe(true);
  });

  it(`shortens a huge message to ${MAX_CONSOLE_MESSAGE} characters`, () => {
    const normalized = normalizeEvent(raw({ message: 'm'.repeat(20_000) }));
    expect(normalized.message.length).toBe(MAX_CONSOLE_MESSAGE);
    expect(ConsoleEntrySchema.safeParse(normalized).success).toBe(true);
  });

  it('redacts before shortening, so a long token is never half shown', () => {
    const token = 'a'.repeat(2000);
    const normalized = normalizeEvent(raw({ message: `token=${token}` }));
    expect(normalized.message).toBe(`token=${REDACTED}`);
  });

  it('handles a missing stack and an empty message', () => {
    expect(normalizeEvent(raw({ message: '   ', stack: null }))).toMatchObject({
      message: '(no message)',
      stack: [],
    });
  });
});

describe('pushEntry', () => {
  it('adds entries in order', () => {
    expect(
      pushEntry([entry('a')], entry('b')).map((item) => item.message),
    ).toEqual(['a', 'b']);
  });

  it(`keeps only the latest ${MAX_CONSOLE_ENTRIES}`, () => {
    let buffer: ConsoleEntry[] = [];
    for (let index = 0; index < 50; index += 1) {
      buffer = pushEntry(buffer, entry(`e${index}`));
    }
    expect(buffer).toHaveLength(MAX_CONSOLE_ENTRIES);
    expect(buffer[0]?.message).toBe('e30');
    expect(buffer.at(-1)?.message).toBe('e49');
  });

  it('counts an error repeated in a row instead of adding it again', () => {
    let buffer = pushEntry([entry('other')], entry('loop', 1));
    buffer = pushEntry(buffer, entry('loop', 2));
    buffer = pushEntry(buffer, entry('loop', 3));
    expect(buffer).toEqual([entry('other'), { ...entry('loop', 3), count: 3 }]);
  });

  it('does not merge errors that differ in kind or stack', () => {
    const first = entry('x');
    const otherKind: ConsoleEntry = { ...first, kind: 'error' };
    const otherStack: ConsoleEntry = { ...first, stack: ['at a'] };
    expect(pushEntry(pushEntry([first], otherKind), otherStack)).toHaveLength(
      3,
    );
  });

  it(`stops counting at ${MAX_REPEAT_COUNT}`, () => {
    const many: ConsoleEntry = { ...entry('loop'), count: MAX_REPEAT_COUNT };
    expect(pushEntry([many], entry('loop'))[0]?.count).toBe(MAX_REPEAT_COUNT);
  });

  it('does not change the buffer it was given', () => {
    const buffer = [entry('a')];
    pushEntry(buffer, entry('a'));
    expect(buffer).toEqual([entry('a')]);
  });
});
