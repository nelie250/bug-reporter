// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';

import { MAX_CONSOLE_MESSAGE } from './console-entry.ts';
import {
  cut,
  describeError,
  MAX_ENTRIES,
  serializeArgs,
} from './console-serialize.ts';

const isNode = (value: object): boolean => value instanceof Node;

describe('serializeArgs', () => {
  it('joins primitives like the console does', () => {
    expect(
      serializeArgs(['Save failed:', 42, true, null, undefined, 10n]),
    ).toBe('Save failed: 42 true null undefined 10n');
  });

  it('shows symbols and functions by name', () => {
    function saveCart(): void {
      // empty
    }
    expect(serializeArgs([Symbol('id'), saveCart, () => 1])).toBe(
      'Symbol(id) [Function saveCart] [Function anonymous]',
    );
  });

  it('shows an Error as name and message', () => {
    expect(serializeArgs(['Failed', new TypeError('x is undefined')])).toBe(
      'Failed TypeError: x is undefined',
    );
  });

  it('shows objects and arrays', () => {
    expect(serializeArgs([{ id: 7, items: ['a', 2], ok: false }])).toBe(
      '{id: 7, items: ["a", 2], ok: false}',
    );
  });

  it('names built-in object types', () => {
    expect(serializeArgs([new Map([[1, 2]])])).toBe('Map {}');
  });

  it('marks circular references', () => {
    const cart: Record<string, unknown> = { id: 1 };
    cart.self = cart;
    const list: unknown[] = [1];
    list.push(list);
    expect(serializeArgs([cart, list])).toBe(
      '{id: 1, self: [Circular]} [1, [Circular]]',
    );
  });

  it('shows the same object twice when it is not circular', () => {
    const shared = { a: 1 };
    expect(serializeArgs([{ x: shared, y: shared }])).toBe(
      '{x: {a: 1}, y: {a: 1}}',
    );
  });

  it('stops at depth 3', () => {
    expect(serializeArgs([{ a: { b: { c: { d: 1 } } } }])).toBe(
      '{a: {b: {c: [Object]}}}',
    );
    expect(serializeArgs([[[[[1]]]]])).toBe('[[[[Array]]]]');
  });

  it(`shows at most ${MAX_ENTRIES} entries`, () => {
    const many = Array.from({ length: 50 }, (_, index) => index);
    const text = serializeArgs([many]);
    expect(text.startsWith('[0, 1, 2')).toBe(true);
    expect(text.endsWith('19, … 30 more]')).toBe(true);
  });

  it('never calls getters and shows them as [getter]', () => {
    let called = false;
    const user = {
      name: 'Ann',
      get token(): string {
        called = true;
        return 'secret';
      },
    };
    expect(serializeArgs([user])).toBe('{name: "Ann", token: [getter]}');
    expect(called).toBe(false);
  });

  it('survives a getter that throws and a Proxy whose traps throw', () => {
    const hostile = new Proxy(
      {},
      {
        ownKeys() {
          throw new Error('nope');
        },
      },
    );
    const badDescriptor = new Proxy(
      { a: 1 },
      {
        getOwnPropertyDescriptor() {
          throw new Error('nope');
        },
      },
    );
    // Object.keys asks for descriptors, so the second object is unreadable
    // as a whole.
    expect(serializeArgs(['x', hostile, badDescriptor])).toBe(
      'x [unreadable] [unreadable]',
    );
  });

  it('shows DOM nodes by tag, id and classes only, never their contents', () => {
    const input = document.createElement('input');
    input.id = 'card';
    input.className = 'field big extra more';
    input.value = '4111 1111 1111 1111';
    input.setAttribute('data-secret', 'x');
    const text = document.createTextNode('private text');

    const shown = serializeArgs([input, text, document], { isNode });

    expect(shown).toBe('<input#card.field.big.extra> #text #document');
    expect(shown).not.toContain('4111');
    expect(shown).not.toContain('private');
  });

  it('cuts huge strings and the whole message', () => {
    const shown = serializeArgs(['x'.repeat(100_000), { y: 'z'.repeat(5000) }]);
    expect(shown.length).toBeLessThanOrEqual(MAX_CONSOLE_MESSAGE);
    expect(shown.endsWith('…')).toBe(true);
  });

  it('shortens nested strings to 200 characters', () => {
    const shown = serializeArgs([{ note: 'n'.repeat(500) }]);
    expect(shown).toBe(`{note: "${'n'.repeat(199)}…"}`);
  });

  it('stays bounded and fast on a huge nested structure', () => {
    const wide = Object.fromEntries(
      Array.from({ length: 20 }, (_, index) => [
        `k${index}`,
        Object.fromEntries(
          Array.from({ length: 20 }, (_, inner) => [
            `j${inner}`,
            'v'.repeat(1000),
          ]),
        ),
      ]),
    );
    const start = performance.now();
    const shown = serializeArgs([wide, wide, wide]);
    expect(shown.length).toBeLessThanOrEqual(MAX_CONSOLE_MESSAGE);
    expect(performance.now() - start).toBeLessThan(100);
  });
});

describe('describeError', () => {
  it('reads name, message and stack', () => {
    const error = new RangeError('too big');
    const described = describeError(error);
    expect(described?.message).toBe('RangeError: too big');
    expect(described?.stack).toContain('too big');
  });

  it('uses the name alone when there is no message', () => {
    expect(describeError(new Error())?.message).toBe('Error');
  });

  it('returns null for values that are not errors', () => {
    expect(describeError('Error: text')).toBeNull();
    expect(describeError({ message: 'fake', name: 'Error' })).toBeNull();
    expect(describeError(null)).toBeNull();
  });

  it('survives an error whose message getter throws', () => {
    let called = false;
    const fake: unknown = Object.create(Error.prototype, {
      message: {
        get() {
          called = true;
          throw new Error('trap');
        },
      },
    });
    expect(() => describeError(fake)).not.toThrow();
    expect(describeError(fake)?.message).toBe('[unreadable error]');
    expect(called).toBe(true);
  });
});

describe('cut', () => {
  it('leaves short text alone', () => {
    expect(cut('abc', 3)).toBe('abc');
  });

  it('never splits an emoji', () => {
    expect(cut('ab😢cd', 4)).toBe('ab…');
    expect(cut('ab😢cd', 5)).toBe('ab😢…');
  });
});
