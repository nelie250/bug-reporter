import { describe, expect, it } from 'vitest';

import {
  GetConsoleErrorsResponseSchema,
  MAX_CONSOLE_ENTRIES,
  MAX_CONSOLE_MESSAGE,
  MAX_EVENT_DETAIL,
} from './console-entry.ts';
import { createConsoleRelay } from './console-relay.ts';

const ID = 'extension-id';
const EXTENSION = { id: ID };
const REQUEST = { type: 'get-console-errors' };

function event(message: string, extra: Record<string, unknown> = {}): string {
  return JSON.stringify({
    kind: 'console.error',
    message,
    stack: null,
    at: 1,
    ...extra,
  });
}

function errorsOf(relay: ReturnType<typeof createConsoleRelay>) {
  const reply = relay.onMessage(REQUEST, EXTENSION);
  if (!reply) {
    throw new Error('The relay did not answer.');
  }
  return reply.errors;
}

describe('createConsoleRelay', () => {
  it('answers with no errors before anything happened', () => {
    expect(createConsoleRelay(ID).onMessage(REQUEST, EXTENSION)).toEqual({
      errors: [],
    });
  });

  it('keeps valid events, oldest first', () => {
    const relay = createConsoleRelay(ID);
    relay.onPageEvent(event('first'));
    relay.onPageEvent(event('second', { kind: 'error', stack: 'at a.js:1:2' }));

    expect(errorsOf(relay)).toEqual([
      { kind: 'console.error', message: 'first', stack: [], at: 1, count: 1 },
      {
        kind: 'error',
        message: 'second',
        stack: ['at a.js:1:2'],
        at: 1,
        count: 1,
      },
    ]);
  });

  it('redacts secrets before keeping them', () => {
    const relay = createConsoleRelay(ID);
    relay.onPageEvent(event('Failed for ada@example.com with token=abc123'));
    const [entry] = errorsOf(relay);
    expect(entry?.message).not.toContain('ada@example.com');
    expect(entry?.message).not.toContain('abc123');
  });

  it.each([
    ['an object', { kind: 'error', message: 'x', stack: null, at: 1 }],
    ['a number', 42],
    ['null', null],
    ['undefined', undefined],
    ['broken JSON', '{"kind":'],
    ['an unknown kind', event('x', { kind: 'warn' })],
    ['an extra field', event('x', { html: '<b>' })],
    ['a negative time', event('x', { at: -1 })],
    ['a detail that is too long', event('x'.repeat(MAX_EVENT_DETAIL))],
  ])('ignores %s from the page', (_name, detail) => {
    const relay = createConsoleRelay(ID);
    relay.onPageEvent(detail);
    expect(errorsOf(relay)).toEqual([]);
  });

  it('keeps only the latest errors, each shortened', () => {
    const relay = createConsoleRelay(ID);
    for (let index = 0; index < MAX_CONSOLE_ENTRIES + 5; index += 1) {
      relay.onPageEvent(event(`error ${index} ${'x'.repeat(5000)}`));
    }
    const errors = errorsOf(relay);
    expect(errors).toHaveLength(MAX_CONSOLE_ENTRIES);
    expect(errors[0]?.message.startsWith('error 5 ')).toBe(true);
    expect(errors.every((e) => e.message.length <= MAX_CONSOLE_MESSAGE)).toBe(
      true,
    );
    expect(GetConsoleErrorsResponseSchema.safeParse({ errors }).success).toBe(
      true,
    );
  });

  it('counts an error repeated in a loop once', () => {
    const relay = createConsoleRelay(ID);
    for (let index = 0; index < 100; index += 1) {
      relay.onPageEvent(event('same'));
    }
    expect(errorsOf(relay)).toEqual([
      expect.objectContaining({ message: 'same', count: 100 }),
    ]);
  });

  it('returns a copy, so the caller cannot change the buffer', () => {
    const relay = createConsoleRelay(ID);
    relay.onPageEvent(event('kept'));
    errorsOf(relay).pop();
    expect(errorsOf(relay)).toHaveLength(1);
  });

  it.each([
    ['another extension', { id: 'other' }],
    ['no extension id', {}],
    ['a content script in a tab', { id: ID, tab: { id: 1 } }],
  ])('does not answer %s', (_name, sender) => {
    const relay = createConsoleRelay(ID);
    relay.onPageEvent(event('secret-ish'));
    expect(relay.onMessage(REQUEST, sender)).toBeNull();
  });

  it('ignores other messages', () => {
    const relay = createConsoleRelay(ID);
    expect(relay.onMessage({ type: 'element-picked' }, EXTENSION)).toBeNull();
    expect(relay.onMessage(REQUEST.type, EXTENSION)).toBeNull();
    expect(relay.onMessage({ ...REQUEST, extra: true }, EXTENSION)).toBeNull();
  });

  it('refuses to answer when its own id is unknown', () => {
    expect(createConsoleRelay('').onMessage(REQUEST, { id: '' })).toBeNull();
  });
});
