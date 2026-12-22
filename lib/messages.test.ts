import { describe, expect, it } from 'vitest';

import {
  ElementPickedMessageSchema,
  failure,
  MAX_ERROR_LENGTH,
  MAX_SELECTOR_LENGTH,
  PickResponseSchema,
} from './messages.ts';
import { validMessage } from './test-fixtures.ts';

describe('ElementPickedMessageSchema', () => {
  it('accepts a valid message', () => {
    expect(ElementPickedMessageSchema.safeParse(validMessage()).success).toBe(
      true,
    );
  });

  it('accepts a negative position for elements partly above or left of the viewport', () => {
    const message = validMessage();
    message.element.rect.x = -40;
    message.element.rect.y = -10;
    expect(ElementPickedMessageSchema.safeParse(message).success).toBe(true);
  });

  const invalidCases: [string, unknown][] = [
    ['null', null],
    ['a string', 'element-picked'],
    ['an array', []],
    ['an empty object', {}],
    ['a wrong type', { ...validMessage(), type: 'take-screenshot' }],
    [
      'an extra top-level key',
      { ...validMessage(), screenshot: 'data:image/png;base64,AA==' },
    ],
    [
      'a missing element',
      { type: 'element-picked', page: validMessage().page },
    ],
    [
      'an empty selector',
      {
        ...validMessage(),
        element: { ...validMessage().element, selector: '' },
      },
    ],
    [
      'a selector that is too long',
      {
        ...validMessage(),
        element: {
          ...validMessage().element,
          selector: 'a'.repeat(MAX_SELECTOR_LENGTH + 1),
        },
      },
    ],
    [
      'a negative width',
      {
        ...validMessage(),
        element: {
          ...validMessage().element,
          rect: { x: 0, y: 0, width: -1, height: 10 },
        },
      },
    ],
    [
      'NaN in the rect',
      {
        ...validMessage(),
        element: {
          ...validMessage().element,
          rect: { x: Number.NaN, y: 0, width: 1, height: 1 },
        },
      },
    ],
    [
      'Infinity in the rect',
      {
        ...validMessage(),
        element: {
          ...validMessage().element,
          rect: { x: 0, y: Number.POSITIVE_INFINITY, width: 1, height: 1 },
        },
      },
    ],
    [
      'a string number',
      {
        ...validMessage(),
        page: { ...validMessage().page, devicePixelRatio: '2' },
      },
    ],
    [
      'a zero viewport',
      {
        ...validMessage(),
        page: { ...validMessage().page, viewport: { width: 0, height: 720 } },
      },
    ],
    [
      'a zero pixel ratio',
      {
        ...validMessage(),
        page: { ...validMessage().page, devicePixelRatio: 0 },
      },
    ],
    [
      'an empty URL',
      { ...validMessage(), page: { ...validMessage().page, url: '' } },
    ],
    [
      'an extra key inside element (for example an input value)',
      {
        ...validMessage(),
        element: { ...validMessage().element, value: 'secret' },
      },
    ],
  ];

  it.each(invalidCases)('rejects %s', (_label, input) => {
    expect(ElementPickedMessageSchema.safeParse(input).success).toBe(false);
  });
});

describe('PickResponseSchema', () => {
  it('accepts success and failure replies', () => {
    expect(PickResponseSchema.safeParse({ ok: true }).success).toBe(true);
    expect(
      PickResponseSchema.safeParse({ ok: false, error: 'Nope' }).success,
    ).toBe(true);
  });

  it.each([
    ['undefined', undefined],
    ['missing ok', { error: 'x' }],
    ['failure without error', { ok: false }],
    ['failure with empty error', { ok: false, error: '' }],
    ['success with extra keys', { ok: true, error: 'x' }],
    ['ok as a string', { ok: 'true' }],
  ])('rejects %s', (_label, input) => {
    expect(PickResponseSchema.safeParse(input).success).toBe(false);
  });
});

describe('failure', () => {
  it('builds a valid failure reply', () => {
    const reply = failure('The tab was closed.');
    expect(reply).toEqual({ ok: false, error: 'The tab was closed.' });
    expect(PickResponseSchema.safeParse(reply).success).toBe(true);
  });

  it('truncates long errors so the reply stays valid', () => {
    const reply = failure('x'.repeat(MAX_ERROR_LENGTH * 2));
    expect(PickResponseSchema.safeParse(reply).success).toBe(true);
    expect(reply.ok).toBe(false);
    if (!reply.ok) {
      expect(reply.error).toHaveLength(MAX_ERROR_LENGTH);
      expect(reply.error.endsWith('…')).toBe(true);
    }
  });

  it('replaces an empty error with a generic one', () => {
    expect(failure('   ')).toEqual({
      ok: false,
      error: 'Something went wrong.',
    });
  });
});
