import { describe, expect, it } from 'vitest';

import { checkSender, type SenderLike } from './sender.ts';

const EXTENSION_ID = 'abcdefghijklmnopabcdefghijklmnop';

function validSender(): SenderLike {
  return {
    id: EXTENSION_ID,
    url: 'https://example.com/page',
    frameId: 0,
    tab: { id: 7, windowId: 3, index: 2 },
  };
}

describe('checkSender', () => {
  it('accepts this extension’s content script in a top-level tab frame', () => {
    expect(checkSender(validSender(), EXTENSION_ID)).toEqual({
      ok: true,
      sender: {
        tabId: 7,
        windowId: 3,
        tabIndex: 2,
        url: 'https://example.com/page',
      },
    });
  });

  it.each<[string, SenderLike]>([
    ['another extension', { ...validSender(), id: 'otherextensionid' }],
    ['a sender without an id', { ...validSender(), id: undefined }],
    [
      'a sender without a tab (popup or background)',
      { ...validSender(), tab: undefined },
    ],
    [
      'a tab without an id',
      { ...validSender(), tab: { windowId: 3, index: 2 } },
    ],
    [
      'a tab with id -1 (TAB_ID_NONE)',
      { ...validSender(), tab: { id: -1, windowId: 3, index: 2 } },
    ],
    [
      'a tab without a window id',
      { ...validSender(), tab: { id: 7, index: 2 } },
    ],
    ['a child frame', { ...validSender(), frameId: 2 }],
    ['a missing frame id', { ...validSender(), frameId: undefined }],
    ['a missing URL', { ...validSender(), url: undefined }],
    ['an empty URL', { ...validSender(), url: '' }],
  ])('rejects %s', (_label, sender) => {
    const result = checkSender(sender, EXTENSION_ID);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.length).toBeGreaterThan(0);
    }
  });

  it('rejects everything when the extension id is empty', () => {
    expect(checkSender({ ...validSender(), id: '' }, '').ok).toBe(false);
  });
});
