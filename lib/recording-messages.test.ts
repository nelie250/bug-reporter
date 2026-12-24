import { describe, expect, it, vi } from 'vitest';

import { RecordingResponseSchema } from './console-entry.ts';
import {
  createRecordingHandler,
  isFromPopup,
  isRecordingMessage,
} from './recording-messages.ts';
import { isRegistered, scriptIds, type RecordingDeps } from './recording.ts';
import { createSerialQueue } from './serial-queue.ts';

const ID = 'extension-id';
const POPUP = `chrome-extension://${ID}/popup.html`;
const SHOP = 'https://shop.example/*';
const FROM_POPUP = { id: ID, url: POPUP };

function setup(granted: string[] = [SHOP], registered: string[] = []) {
  const state = { granted: [...granted], registered: [...registered] };
  const deps = {
    getGrantedOrigins: vi.fn(() => Promise.resolve([...state.granted])),
    getRegisteredIds: vi.fn(() => Promise.resolve([...state.registered])),
    register: vi.fn((scripts: { id: string }[]) => {
      const ids = scripts.map((script) => script.id);
      if (ids.some((id) => state.registered.includes(id))) {
        return Promise.reject(new Error('Duplicate script ID'));
      }
      state.registered.push(...ids);
      return Promise.resolve();
    }),
    unregister: vi.fn((ids: string[]) => {
      state.registered = state.registered.filter((id) => !ids.includes(id));
      return Promise.resolve();
    }),
    removeOrigin: vi.fn((pattern: string) => {
      const before = state.granted.length;
      state.granted = state.granted.filter((origin) => origin !== pattern);
      return Promise.resolve(state.granted.length < before);
    }),
  } satisfies RecordingDeps;
  const handle = createRecordingHandler(deps, {
    extensionId: ID,
    popupUrl: POPUP,
    run: createSerialQueue(),
  });
  return { deps, state, handle };
}

describe('isRecordingMessage', () => {
  it('spots recording messages, even invalid ones', () => {
    expect(isRecordingMessage({ type: 'recording-enable' })).toBe(true);
    expect(isRecordingMessage({ type: 'recording-disable', x: 1 })).toBe(true);
  });

  it.each([{ type: 'element-picked' }, 'recording-enable', null, undefined])(
    'leaves %j to the other handler',
    (raw) => {
      expect(isRecordingMessage(raw)).toBe(false);
    },
  );
});

describe('isFromPopup', () => {
  it('accepts the popup, with or without a query', () => {
    expect(isFromPopup(FROM_POPUP, ID, POPUP)).toBe(true);
    expect(isFromPopup({ id: ID, url: `${POPUP}?x=1` }, ID, POPUP)).toBe(true);
  });

  it('accepts the popup page opened in a tab', () => {
    expect(isFromPopup({ ...FROM_POPUP, tab: { id: 3 } }, ID, POPUP)).toBe(
      true,
    );
  });

  it.each([
    ['another extension', { id: 'other', url: POPUP }],
    [
      'a content script in a tab',
      { id: ID, url: 'https://shop.example/', tab: { id: 3 } },
    ],
    [
      'a page pretending in its path',
      { id: ID, url: `https://shop.example/${POPUP}` },
    ],
    [
      'another extension’s popup',
      { id: ID, url: 'chrome-extension://other/popup.html' },
    ],
    [
      'the report page',
      { id: ID, url: `chrome-extension://${ID}/report.html` },
    ],
    ['a web page', { id: ID, url: 'https://shop.example/popup.html' }],
    ['no address', { id: ID }],
  ])('refuses %s', (_name, sender) => {
    expect(isFromPopup(sender, ID, POPUP)).toBe(false);
  });

  it('refuses everything when its own id is unknown', () => {
    expect(isFromPopup({ id: '', url: POPUP }, '', POPUP)).toBe(false);
  });
});

describe('createRecordingHandler', () => {
  it('turns recording on for a granted site', async () => {
    const { handle, state } = setup();
    const reply = await handle(
      { type: 'recording-enable', pattern: SHOP },
      FROM_POPUP,
    );
    expect(reply).toEqual({ ok: true });
    expect(RecordingResponseSchema.safeParse(reply).success).toBe(true);
    expect(isRegistered(SHOP, state.registered)).toBe(true);
  });

  it('does not register twice when two requests overlap', async () => {
    const { handle, deps } = setup();
    const message = { type: 'recording-enable', pattern: SHOP };
    const replies = await Promise.all([
      handle(message, FROM_POPUP),
      handle(message, FROM_POPUP),
    ]);
    expect(replies).toEqual([{ ok: true }, { ok: true }]);
    expect(deps.register).toHaveBeenCalledTimes(1);
  });

  it('turns recording off and reports whether access was removed', async () => {
    const ids = scriptIds(SHOP);
    const { handle, state } = setup([SHOP], [ids.relay, ids.main]);
    const reply = await handle(
      { type: 'recording-disable', pattern: SHOP },
      FROM_POPUP,
    );
    expect(reply).toEqual({ ok: true, accessRemoved: true });
    expect(state.registered).toEqual([]);
    expect(state.granted).toEqual([]);
  });

  it('says when Chrome kept "On all sites" access', async () => {
    const ids = scriptIds(SHOP);
    const { handle, state } = setup(['https://*/*'], [ids.relay, ids.main]);
    const reply = await handle(
      { type: 'recording-disable', pattern: SHOP },
      FROM_POPUP,
    );
    expect(reply).toEqual({ ok: true, accessRemoved: false });
    expect(state.registered).toEqual([]);
  });

  it('refuses a site without access', async () => {
    const { handle, deps } = setup([]);
    const reply = await handle(
      { type: 'recording-enable', pattern: SHOP },
      FROM_POPUP,
    );
    expect(reply.ok).toBe(false);
    expect(deps.register).not.toHaveBeenCalled();
  });

  it.each(['https://*/*', '*://*/*', 'https://*.example.com/*'])(
    'refuses the broad pattern %j',
    async (pattern) => {
      const { handle, deps } = setup([pattern]);
      const reply = await handle(
        { type: 'recording-enable', pattern },
        FROM_POPUP,
      );
      expect(reply).toEqual({
        ok: false,
        error: 'Recording can only be turned on for one site at a time.',
      });
      expect(deps.register).not.toHaveBeenCalled();
    },
  );

  it('refuses a sender that is not the popup', async () => {
    const { handle, deps } = setup();
    const reply = await handle(
      { type: 'recording-enable', pattern: SHOP },
      { id: ID, url: 'https://shop.example/', tab: { id: 1 } },
    );
    expect(reply).toEqual({
      ok: false,
      error: 'Message came from an unknown sender.',
    });
    expect(deps.getRegisteredIds).not.toHaveBeenCalled();
  });

  it.each([
    { type: 'recording-enable' },
    { type: 'recording-enable', pattern: '' },
    { type: 'recording-enable', pattern: 'x'.repeat(301) },
    { type: 'recording-enable', pattern: SHOP, extra: 1 },
  ])('refuses the invalid message %j', async (raw) => {
    const { handle } = setup();
    expect(await handle(raw, FROM_POPUP)).toEqual({
      ok: false,
      error: 'Bug Reporter received an invalid message.',
    });
  });

  it('reports a browser failure instead of throwing', async () => {
    const { handle, deps } = setup();
    deps.register.mockRejectedValueOnce(new Error('Registration failed'));
    expect(
      await handle({ type: 'recording-enable', pattern: SHOP }, FROM_POPUP),
    ).toEqual({ ok: false, error: 'Registration failed' });
  });
});
