import { describe, expect, it } from 'vitest';

import {
  ConsoleEntriesSchema,
  ConsoleEntrySchema,
  decodeConsoleEvent,
  GetConsoleErrorsResponseSchema,
  MAX_CONSOLE_ENTRIES,
  MAX_EVENT_DETAIL,
  RecordingRequestSchema,
  RecordingResponseSchema,
  type ConsoleEntry,
} from './console-entry.ts';

function validEntry(): ConsoleEntry {
  return {
    kind: 'console.error',
    message: 'Save failed',
    stack: ['at save (app.js:1:1)'],
    at: 1000,
    count: 1,
  };
}

describe('decodeConsoleEvent', () => {
  const event = {
    kind: 'unhandledrejection',
    message: 'Error: nope',
    stack: null,
    at: 5,
  };

  it('reads a valid event', () => {
    expect(decodeConsoleEvent(JSON.stringify(event))).toEqual(event);
  });

  it.each([
    ['an object instead of a string', event],
    ['a number', 42],
    ['broken JSON', '{"kind":'],
    ['an unknown kind', JSON.stringify({ ...event, kind: 'warn' })],
    ['an extra field', JSON.stringify({ ...event, cookie: 'x' })],
    ['a negative time', JSON.stringify({ ...event, at: -1 })],
    ['a missing field', JSON.stringify({ kind: 'error', message: 'x' })],
    [
      'a detail over the limit',
      JSON.stringify({ ...event, message: 'x'.repeat(MAX_EVENT_DETAIL) }),
    ],
  ])('rejects %s', (_label, detail) => {
    expect(decodeConsoleEvent(detail)).toBeNull();
  });
});

describe('ConsoleEntrySchema', () => {
  it('accepts a valid entry', () => {
    expect(ConsoleEntrySchema.safeParse(validEntry()).success).toBe(true);
  });

  it.each([
    ['a long message', { message: 'x'.repeat(1001) }],
    ['too many stack lines', { stack: Array(11).fill('at x') }],
    ['a long stack line', { stack: ['x'.repeat(301)] }],
    ['a zero count', { count: 0 }],
    ['a fractional count', { count: 1.5 }],
    ['a huge count', { count: 10_000 }],
    ['an unknown kind', { kind: 'warn' }],
  ])('rejects %s', (_label, change) => {
    expect(
      ConsoleEntrySchema.safeParse({ ...validEntry(), ...change }).success,
    ).toBe(false);
  });

  it(`allows at most ${MAX_CONSOLE_ENTRIES} entries`, () => {
    const entries = Array.from({ length: MAX_CONSOLE_ENTRIES }, validEntry);
    expect(ConsoleEntriesSchema.safeParse(entries).success).toBe(true);
    expect(
      ConsoleEntriesSchema.safeParse([...entries, validEntry()]).success,
    ).toBe(false);
  });
});

describe('messages', () => {
  it('validates the relay answer', () => {
    expect(
      GetConsoleErrorsResponseSchema.safeParse({ errors: [validEntry()] })
        .success,
    ).toBe(true);
    expect(
      GetConsoleErrorsResponseSchema.safeParse({ errors: [{ message: 'x' }] })
        .success,
    ).toBe(false);
  });

  it('validates recording requests and responses', () => {
    expect(
      RecordingRequestSchema.safeParse({
        type: 'recording-enable',
        pattern: 'https://shop.example/*',
      }).success,
    ).toBe(true);
    expect(
      RecordingRequestSchema.safeParse({ type: 'recording-all', pattern: 'x' })
        .success,
    ).toBe(false);
    expect(RecordingResponseSchema.safeParse({ ok: true }).success).toBe(true);
    expect(
      RecordingResponseSchema.safeParse({ ok: false, error: '' }).success,
    ).toBe(false);
  });
});
