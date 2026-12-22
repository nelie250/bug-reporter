import { describe, expect, it, vi } from 'vitest';

import {
  createCaptureHandler,
  RATE_LIMIT_RETRY_MS,
  readConsoleReply,
  type CaptureDeps,
  type MarkedScreenshot,
} from './capture-flow.ts';
import { MAX_SCREENSHOT_CHARS, type Draft } from './draft.ts';
import type { SenderLike } from './sender.ts';
import { validMessage } from './test-fixtures.ts';

const EXTENSION_ID = 'abcdefghijklmnopabcdefghijklmnop';
const DRAFT_ID = '123e4567-e89b-42d3-a456-426614174000';
const PNG = 'data:image/png;base64,iVBORw0KGgo=';
const JPEG = 'data:image/jpeg;base64,/9j/4AAQ';
const RATE_LIMIT = new Error(
  'This request exceeds the MAX_CAPTURE_VISIBLE_TAB_CALLS_PER_SECOND quota.',
);

function sender(): SenderLike {
  return {
    id: EXTENSION_ID,
    url: 'https://example.com/cart?id=1#top',
    frameId: 0,
    tab: { id: 7, windowId: 3, index: 2 },
  };
}

function marked(overrides: Partial<MarkedScreenshot> = {}): MarkedScreenshot {
  return {
    image: { width: 1600, height: 900 },
    mark: { x: 12, y: 25, width: 126, height: 38 },
    encode: (type) => Promise.resolve(type === 'image/png' ? PNG : JPEG),
    ...overrides,
  };
}

function setup(overrides: Partial<CaptureDeps> = {}) {
  let clock = 10_000;
  const saved: Draft[] = [];

  const mocks = {
    sleep: vi.fn((ms: number) => {
      clock += ms;
      return Promise.resolve();
    }),
    getTab: vi.fn(() =>
      Promise.resolve({ active: true, url: 'https://example.com/cart?id=1' }),
    ),
    captureVisibleTab: vi.fn(() => Promise.resolve(PNG)),
    markScreenshot: vi.fn(() => Promise.resolve(marked())),
    saveDraft: vi.fn((draft: Draft) => {
      saved.push(draft);
      return Promise.resolve();
    }),
    openReport: vi.fn(() => Promise.resolve()),
    clearDraftForm: vi.fn(() => Promise.resolve()),
    getConsoleErrors: vi.fn((): Promise<unknown> =>
      Promise.reject(new Error('Receiving end does not exist.')),
    ),
  };

  const deps: CaptureDeps = {
    extensionId: EXTENSION_ID,
    userAgent:
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/143.0.0.0 Safari/537.36',
    now: () => clock,
    newId: () => DRAFT_ID,
    ...mocks,
    ...overrides,
  };

  return { mocks, handle: createCaptureHandler(deps), saved };
}

function expectError(
  result: Awaited<ReturnType<ReturnType<typeof createCaptureHandler>>>,
  pattern: RegExp,
): void {
  expect(result.ok).toBe(false);
  if (!result.ok) {
    expect(result.error).toMatch(pattern);
  }
}

describe('createCaptureHandler: success', () => {
  it('captures the sender’s window, stores one draft and opens the report next to the tab', async () => {
    const { mocks, handle, saved } = setup();

    const result = await handle(validMessage(), sender());

    expect(result).toEqual({ ok: true });
    expect(mocks.captureVisibleTab).toHaveBeenCalledWith(3);
    expect(mocks.markScreenshot).toHaveBeenCalledWith(
      PNG,
      { width: 1280, height: 720 },
      { x: 10, y: 20, width: 100, height: 30 },
    );
    expect(saved).toHaveLength(1);
    expect(saved[0]?.id).toBe(DRAFT_ID);
    expect(saved[0]?.screenshot).toBe(PNG);
    expect(saved[0]?.details.pageUrl).toBe('https://example.com/cart');
    expect(mocks.openReport).toHaveBeenCalledWith(DRAFT_ID, 7, 3);
  });
});

describe('createCaptureHandler: rejected input', () => {
  it.each([
    ['null', null],
    ['a wrong type', { ...validMessage(), type: 'something-else' }],
    ['an extra field', { ...validMessage(), extra: true }],
    [
      'a broken rect',
      { ...validMessage(), element: { ...validMessage().element, rect: null } },
    ],
  ])('rejects %s without capturing', async (_label, message) => {
    const { mocks, handle } = setup();

    expectError(await handle(message, sender()), /invalid message/);
    expect(mocks.captureVisibleTab).not.toHaveBeenCalled();
    expect(mocks.saveDraft).not.toHaveBeenCalled();
  });

  it.each<[string, SenderLike]>([
    ['another extension', { ...sender(), id: 'someone-else' }],
    ['a sender without a tab', { ...sender(), tab: undefined }],
    ['a child frame', { ...sender(), frameId: 1 }],
  ])('rejects %s before reading the message', async (_label, from) => {
    const { mocks, handle } = setup();

    const result = await handle(validMessage(), from);
    expect(result.ok).toBe(false);
    expect(mocks.getTab).not.toHaveBeenCalled();
    expect(mocks.captureVisibleTab).not.toHaveBeenCalled();
  });

  it('rejects a message whose page URL is not valid', async () => {
    const { mocks, handle } = setup();
    const message = validMessage();
    message.page.url = 'not a url';

    expectError(await handle(message, sender()), /address is not valid/);
    expect(mocks.captureVisibleTab).not.toHaveBeenCalled();
  });
});

describe('createCaptureHandler: tab state', () => {
  it('refuses when the tab is no longer in front', async () => {
    const { mocks, handle } = setup({
      getTab: () =>
        Promise.resolve({ active: false, url: 'https://example.com/cart' }),
    });

    expectError(await handle(validMessage(), sender()), /no longer in front/);
    expect(mocks.captureVisibleTab).not.toHaveBeenCalled();
  });

  it('refuses when the tab navigated to another page', async () => {
    const { mocks, handle } = setup({
      getTab: () =>
        Promise.resolve({ active: true, url: 'https://example.com/checkout' }),
    });

    expectError(await handle(validMessage(), sender()), /page changed/);
    expect(mocks.captureVisibleTab).not.toHaveBeenCalled();
  });

  it('allows a hash change on the same page', async () => {
    const { handle } = setup({
      getTab: () =>
        Promise.resolve({
          active: true,
          url: 'https://example.com/cart?id=1#reviews',
        }),
    });

    expect(await handle(validMessage(), sender())).toEqual({ ok: true });
  });

  it('reports a lost activeTab grant when the tab URL is hidden', async () => {
    const { handle } = setup({
      getTab: () => Promise.resolve({ active: true, url: undefined }),
    });

    expectError(await handle(validMessage(), sender()), /no longer has access/);
  });

  it('reports a closed tab', async () => {
    const { handle } = setup({
      getTab: () => Promise.reject(new Error('No tab with id: 7.')),
    });

    expectError(await handle(validMessage(), sender()), /tab was closed/);
  });
});

describe('createCaptureHandler: captureVisibleTab failures', () => {
  it('retries once after the rate limit and succeeds', async () => {
    const capture = vi
      .fn<(windowId: number) => Promise<string>>()
      .mockRejectedValueOnce(RATE_LIMIT)
      .mockResolvedValueOnce(PNG);
    const { mocks, handle } = setup({ captureVisibleTab: capture });

    expect(await handle(validMessage(), sender())).toEqual({ ok: true });
    expect(capture).toHaveBeenCalledTimes(2);
    expect(mocks.sleep).toHaveBeenCalledWith(RATE_LIMIT_RETRY_MS);
  });

  it('fails clearly when the rate limit is hit twice', async () => {
    const capture = vi.fn(() => Promise.reject(RATE_LIMIT));
    const { mocks, handle } = setup({ captureVisibleTab: capture });

    expectError(
      await handle(validMessage(), sender()),
      /two screenshots per second/,
    );
    expect(capture).toHaveBeenCalledTimes(2);
    expect(mocks.saveDraft).not.toHaveBeenCalled();
  });

  it('spaces captures at least 550 ms apart', async () => {
    const { mocks, handle } = setup();

    await handle(validMessage(), sender());
    await handle(validMessage(), sender());

    expect(mocks.sleep).toHaveBeenCalledWith(550);
  });

  it('re-checks the tab before retrying', async () => {
    const getTab = vi
      .fn<CaptureDeps['getTab']>()
      .mockResolvedValueOnce({
        active: true,
        url: 'https://example.com/cart?id=1',
      })
      .mockResolvedValueOnce({
        active: true,
        url: 'https://example.com/other',
      });
    const capture = vi.fn(() => Promise.reject(RATE_LIMIT));
    const { handle } = setup({ getTab, captureVisibleTab: capture });

    expectError(await handle(validMessage(), sender()), /page changed/);
    expect(capture).toHaveBeenCalledTimes(1);
  });

  it('reports a lost permission from captureVisibleTab', async () => {
    const { handle } = setup({
      captureVisibleTab: () =>
        Promise.reject(
          new Error(
            "Either the '<all_urls>' or 'activeTab' permission is required.",
          ),
        ),
    });

    expectError(await handle(validMessage(), sender()), /no longer has access/);
  });

  it('reports a restricted page from captureVisibleTab', async () => {
    const { handle } = setup({
      captureVisibleTab: () =>
        Promise.reject(new Error('Cannot access a chrome:// URL')),
    });

    expectError(
      await handle(validMessage(), sender()),
      /does not let extensions/,
    );
  });

  it('refuses a second message while a capture is running', async () => {
    let release: (value: string) => void = () => {};
    const capture = vi.fn(
      () =>
        new Promise<string>((resolve) => {
          release = resolve;
        }),
    );
    const { handle } = setup({ captureVisibleTab: capture });

    const first = handle(validMessage(), sender());
    await vi.waitFor(() => {
      expect(capture).toHaveBeenCalledTimes(1);
    });
    expectError(await handle(validMessage(), sender()), /still taking/);

    release(PNG);
    expect(await first).toEqual({ ok: true });
  });
});

describe('createCaptureHandler: size and storage', () => {
  it('clears the previous form after saving the new capture', async () => {
    const order: string[] = [];
    const { mocks, handle } = setup({
      saveDraft: () => {
        order.push('save');
        return Promise.resolve();
      },
      clearDraftForm: () => {
        order.push('clear');
        return Promise.resolve();
      },
    });

    expect(await handle(validMessage(), sender())).toEqual({ ok: true });
    expect(order).toEqual(['save', 'clear']);
    expect(mocks.openReport).toHaveBeenCalledTimes(1);
  });

  it('still opens the report when clearing the old form fails', async () => {
    const { mocks, handle } = setup({
      clearDraftForm: () => Promise.reject(new Error('storage busy')),
    });

    expect(await handle(validMessage(), sender())).toEqual({ ok: true });
    expect(mocks.openReport).toHaveBeenCalledTimes(1);
  });

  it('does not clear the old form when saving the capture fails', async () => {
    const { mocks, handle } = setup({
      saveDraft: () => Promise.reject(new Error('quota')),
    });

    await handle(validMessage(), sender());
    expect(mocks.clearDraftForm).not.toHaveBeenCalled();
  });

  it('falls back to JPEG when the PNG is too big', async () => {
    const bigPng = `data:image/png;base64,${'A'.repeat(MAX_SCREENSHOT_CHARS)}`;
    const { handle, saved } = setup({
      markScreenshot: () =>
        Promise.resolve(
          marked({
            encode: (type) =>
              Promise.resolve(type === 'image/png' ? bigPng : JPEG),
          }),
        ),
    });

    expect(await handle(validMessage(), sender())).toEqual({ ok: true });
    expect(saved[0]?.screenshot).toBe(JPEG);
  });

  it('fails clearly when even the JPEG is too big', async () => {
    const big = `data:image/jpeg;base64,${'A'.repeat(MAX_SCREENSHOT_CHARS)}`;
    const { mocks, handle } = setup({
      markScreenshot: () =>
        Promise.resolve(marked({ encode: () => Promise.resolve(big) })),
    });

    expectError(
      await handle(validMessage(), sender()),
      /more than the 8\.0 MB/,
    );
    expect(mocks.saveDraft).not.toHaveBeenCalled();
    expect(mocks.openReport).not.toHaveBeenCalled();
  });

  it('fails clearly when storage rejects the draft (quota exceeded)', async () => {
    const { mocks, handle } = setup({
      saveDraft: () => Promise.reject(new Error('QUOTA_BYTES quota exceeded')),
    });

    expectError(await handle(validMessage(), sender()), /temporary storage/);
    expect(mocks.openReport).not.toHaveBeenCalled();
  });

  it('fails clearly when marking fails', async () => {
    const { handle } = setup({
      markScreenshot: () => Promise.reject(new Error('decode failed')),
    });

    expectError(await handle(validMessage(), sender()), /Could not mark/);
  });

  it('fails clearly when the report tab cannot be opened', async () => {
    const { handle } = setup({
      openReport: () => Promise.reject(new Error('nope')),
    });

    expectError(await handle(validMessage(), sender()), /report tab/);
  });

  it('stores a null mark when the element is off-screen', async () => {
    const { handle, saved } = setup({
      markScreenshot: () => Promise.resolve(marked({ mark: null })),
    });

    expect(await handle(validMessage(), sender())).toEqual({ ok: true });
    expect(saved[0]?.mark).toBeNull();
  });
});

const ERROR_ENTRY = {
  kind: 'console.error',
  message: 'TypeError: x is undefined',
  stack: ['at app.js:1:2'],
  at: 5,
  count: 1,
} as const;

describe('readConsoleReply', () => {
  it('treats a valid reply as recording on', () => {
    expect(readConsoleReply({ errors: [ERROR_ENTRY] })).toEqual({
      recording: 'on',
      errors: [ERROR_ENTRY],
    });
    expect(readConsoleReply({ errors: [] })).toEqual({
      recording: 'on',
      errors: [],
    });
  });

  it.each([
    ['nothing', undefined],
    ['a string', 'errors'],
    ['an extra field', { errors: [], html: '<b>' }],
    ['a broken entry', { errors: [{ ...ERROR_ENTRY, count: 0 }] }],
    [
      'too many errors',
      { errors: Array.from({ length: 21 }, () => ERROR_ENTRY) },
    ],
    [
      'a message that is too long',
      { errors: [{ ...ERROR_ENTRY, message: 'x'.repeat(1001) }] },
    ],
  ])('treats %s as recording off', (_name, reply) => {
    expect(readConsoleReply(reply)).toEqual({ recording: 'off', errors: [] });
  });
});

describe('createCaptureHandler: console errors', () => {
  it('stores the errors the relay sent, asking the sender’s tab', async () => {
    const { mocks, handle, saved } = setup({
      getConsoleErrors: vi.fn(() => Promise.resolve({ errors: [ERROR_ENTRY] })),
    });

    expect(await handle(validMessage(), sender())).toEqual({ ok: true });
    expect(saved[0]?.details.consoleRecording).toBe('on');
    expect(saved[0]?.details.consoleErrors).toEqual([ERROR_ENTRY]);
    expect(mocks.captureVisibleTab).toHaveBeenCalledTimes(1);
  });

  it('asks the relay in the tab that sent the pick', async () => {
    const getConsoleErrors = vi.fn(() => Promise.resolve({ errors: [] }));
    const { handle } = setup({ getConsoleErrors });
    await handle(validMessage(), sender());
    expect(getConsoleErrors).toHaveBeenCalledWith(7);
  });

  it('records "off" when no relay answers, and still opens the report', async () => {
    const { mocks, handle, saved } = setup();

    expect(await handle(validMessage(), sender())).toEqual({ ok: true });
    expect(saved[0]?.details.consoleRecording).toBe('off');
    expect(saved[0]?.details.consoleErrors).toEqual([]);
    expect(mocks.openReport).toHaveBeenCalledTimes(1);
  });

  it('drops an invalid reply instead of storing it', async () => {
    const { handle, saved } = setup({
      getConsoleErrors: () =>
        Promise.resolve({ errors: [{ ...ERROR_ENTRY, kind: 'warn' }] }),
    });

    expect(await handle(validMessage(), sender())).toEqual({ ok: true });
    expect(saved[0]?.details.consoleRecording).toBe('off');
    expect(saved[0]?.details.consoleErrors).toEqual([]);
  });

  it('does not ask for errors when the pick is rejected', async () => {
    const getConsoleErrors = vi.fn(() => Promise.resolve({ errors: [] }));
    const { handle } = setup({ getConsoleErrors });
    await handle(null, sender());
    expect(getConsoleErrors).not.toHaveBeenCalled();
  });
});
