import { describe, expect, it, vi } from 'vitest';

import {
  covers,
  disableRecording,
  enableRecording,
  hasBroadAccess,
  isCoveredBy,
  isExactOriginPattern,
  isRegistered,
  MAIN_SCRIPT,
  patternFromScriptId,
  planSync,
  recordingState,
  recordingTarget,
  recordingView,
  RELAY_SCRIPT,
  scriptIds,
  scriptsFor,
  syncRecording,
  type RecordingDeps,
} from './recording.ts';

const SHOP = 'https://shop.example/*';
const BROAD = ['https://*/*', '*://*/*', 'https://*.example.com/*'];

function bothIds(pattern: string): string[] {
  const ids = scriptIds(pattern);
  return [ids.relay, ids.main];
}

/** Fake browser calls that keep state and record the order of calls. */
function fakeDeps(granted: string[] = [], registered: string[] = []) {
  const state = { granted: [...granted], registered: [...registered] };
  const calls: string[] = [];
  const deps = {
    getGrantedOrigins: vi.fn(() => Promise.resolve([...state.granted])),
    getRegisteredIds: vi.fn(() => Promise.resolve([...state.registered])),
    register: vi.fn((scripts: { id: string }[]) => {
      calls.push(`register:${scripts.map((script) => script.id).join(',')}`);
      state.registered.push(...scripts.map((script) => script.id));
      return Promise.resolve();
    }),
    unregister: vi.fn((ids: string[]) => {
      calls.push(`unregister:${ids.join(',')}`);
      state.registered = state.registered.filter((id) => !ids.includes(id));
      return Promise.resolve();
    }),
    removeOrigin: vi.fn((pattern: string) => {
      calls.push(`remove:${pattern}`);
      const before = state.granted.length;
      state.granted = state.granted.filter((origin) => origin !== pattern);
      return Promise.resolve(state.granted.length < before);
    }),
  } satisfies RecordingDeps;
  return { deps, state, calls };
}

describe('recordingTarget', () => {
  it.each([
    ['https://shop.example/cart?id=1#top', SHOP, 'shop.example'],
    ['http://localhost:3000/a', 'http://localhost:3000/*', 'localhost:3000'],
    ['https://shop.example:443/', SHOP, 'shop.example'],
    ['http://[::1]:8080/', 'http://[::1]:8080/*', '[::1]:8080'],
  ])('uses the exact origin of %j', (url, pattern, host) => {
    expect(recordingTarget(url)).toEqual({ ok: true, pattern, host });
  });

  it.each([
    'chrome://settings',
    'chrome://newtab/',
    'https://chromewebstore.google.com/detail/x',
    'chrome-extension://abc/page.html',
    'file:///C:/site/index.html',
    'ftp://files.example/',
    'not a url',
    undefined,
  ])('refuses %j with a reason', (url) => {
    const target = recordingTarget(url);
    expect(target.ok).toBe(false);
    expect(!target.ok && target.reason.length).toBeGreaterThan(10);
  });
});

describe('isExactOriginPattern', () => {
  it.each([SHOP, 'http://localhost:3000/*', 'http://[::1]:8080/*'])(
    'accepts the single site %j',
    (pattern) => {
      expect(isExactOriginPattern(pattern)).toBe(true);
    },
  );

  it.each([
    ...BROAD,
    '<all_urls>',
    'http://*/*',
    '*://shop.example/*',
    'file:///*',
    'https://shop.example/cart/*',
    'https://shop.example',
    '',
  ])('rejects %j', (pattern) => {
    expect(isExactOriginPattern(pattern)).toBe(false);
  });
});

describe('hasBroadAccess', () => {
  it('spots access to all sites or a wildcard domain', () => {
    expect(hasBroadAccess([SHOP])).toBe(false);
    expect(hasBroadAccess([])).toBe(false);
    for (const pattern of BROAD) {
      expect(hasBroadAccess([SHOP, pattern])).toBe(true);
    }
  });
});

describe('covers', () => {
  it.each([
    ['https://shop.example/*', SHOP],
    ['https://*/*', SHOP],
    ['*://*/*', SHOP],
    ['<all_urls>', SHOP],
    ['https://*.example/*', SHOP],
    ['https://*.example/*', 'https://a.b.example/*'],
    ['http://localhost/*', 'http://localhost:3000/*'],
    ['http://localhost:3000/*', 'http://localhost:3000/*'],
    ['https://SHOP.example/*', SHOP],
    ['http://[::1]/*', 'http://[::1]:8080/*'],
  ])('%j gives access to %j', (granted, site) => {
    expect(covers(granted, site)).toBe(true);
  });

  it.each([
    ['http://shop.example/*', SHOP],
    ['https://other.example/*', SHOP],
    ['https://*.example.com/*', SHOP],
    ['https://*.shop.example/*', 'https://notshop.example/*'],
    ['https://*.example/*', 'https://example.evil/*'],
    ['http://localhost:8080/*', 'http://localhost:3000/*'],
    ['ftp://*/*', SHOP],
    ['not a pattern', SHOP],
    ['', SHOP],
  ])('%j does not give access to %j', (granted, site) => {
    expect(covers(granted, site)).toBe(false);
  });

  it.each(BROAD)('never treats the broad pattern %j as a site', (pattern) => {
    expect(covers('<all_urls>', pattern)).toBe(false);
    expect(covers(pattern, pattern)).toBe(false);
  });

  it('checks every granted pattern', () => {
    expect(isCoveredBy(SHOP, ['https://other.example/*', 'https://*/*'])).toBe(
      true,
    );
    expect(isCoveredBy(SHOP, [])).toBe(false);
  });
});

describe('scriptsFor', () => {
  it('registers the relay first, then the main-world capture', () => {
    expect(scriptsFor(SHOP)).toEqual([
      {
        id: 'bug-reporter-relay:https://shop.example/*',
        js: [RELAY_SCRIPT],
        matches: [SHOP],
        runAt: 'document_start',
        world: 'ISOLATED',
        allFrames: false,
        persistAcrossSessions: true,
      },
      {
        id: 'bug-reporter-main:https://shop.example/*',
        js: [MAIN_SCRIPT],
        matches: [SHOP],
        runAt: 'document_start',
        world: 'MAIN',
        allFrames: false,
        persistAcrossSessions: true,
      },
    ]);
  });

  it('uses ids that do not start with "_"', () => {
    for (const script of scriptsFor(SHOP)) {
      expect(script.id.startsWith('_')).toBe(false);
    }
  });

  it.each(BROAD)('refuses the broad pattern %j', (pattern) => {
    expect(() => scriptsFor(pattern)).toThrow(/Not a single site/);
  });

  it('reads the site back from a script id', () => {
    const ids = scriptIds(SHOP);
    expect(patternFromScriptId(ids.relay)).toBe(SHOP);
    expect(patternFromScriptId(ids.main)).toBe(SHOP);
    expect(patternFromScriptId('someone-else')).toBeNull();
  });
});

describe('planSync', () => {
  it('registers every granted single site', () => {
    expect(planSync([SHOP, 'http://localhost:3000/*'], [])).toEqual({
      register: [SHOP, 'http://localhost:3000/*'],
      unregister: [],
    });
  });

  it.each(BROAD)('ignores the broad pattern %j', (pattern) => {
    expect(planSync([pattern], [])).toEqual({ register: [], unregister: [] });
  });

  it('registers single sites next to "On all sites" access', () => {
    expect(planSync(['https://*/*', 'http://*/*', SHOP], [])).toEqual({
      register: [SHOP],
      unregister: [],
    });
  });

  it('does nothing when everything matches', () => {
    expect(planSync([SHOP], bothIds(SHOP))).toEqual({
      register: [],
      unregister: [],
    });
  });

  it('removes scripts for sites no longer granted', () => {
    expect(planSync([], bothIds(SHOP))).toEqual({
      register: [],
      unregister: bothIds(SHOP),
    });
  });

  it('removes scripts registered for a broad pattern', () => {
    const broadIds = bothIds('https://*/*');
    expect(planSync(['https://*/*'], broadIds)).toEqual({
      register: [],
      unregister: broadIds,
    });
  });

  it('keeps a site turned on while access is set to all sites', () => {
    // Chrome does not list the site separately in that case.
    expect(planSync(['https://*/*', 'http://*/*'], bothIds(SHOP))).toEqual({
      register: [],
      unregister: [],
    });
  });

  it('removes that site when "On all sites" is taken away', () => {
    expect(planSync([], bothIds(SHOP))).toEqual({
      register: [],
      unregister: bothIds(SHOP),
    });
  });

  it.each(BROAD)('does not keep a half-registered pair under %j', (pattern) => {
    const { relay } = scriptIds(SHOP);
    expect(planSync([pattern], [relay])).toEqual({
      register: [],
      unregister: [relay],
    });
  });

  it('replaces a half-registered pair', () => {
    const { main } = scriptIds(SHOP);
    expect(planSync([SHOP], [main])).toEqual({
      register: [SHOP],
      unregister: [main],
    });
  });

  it('leaves scripts that are not ours alone', () => {
    expect(planSync([], ['other-script'])).toEqual({
      register: [],
      unregister: [],
    });
  });
});

describe('enableRecording', () => {
  it('registers both scripts once', async () => {
    const { deps, state } = fakeDeps([SHOP]);
    await enableRecording(deps, SHOP);
    await enableRecording(deps, SHOP);
    expect(deps.register).toHaveBeenCalledTimes(1);
    expect(isRegistered(SHOP, state.registered)).toBe(true);
  });

  it('replaces a half-registered pair', async () => {
    const { deps, calls } = fakeDeps([SHOP], [scriptIds(SHOP).relay]);
    await enableRecording(deps, SHOP);
    expect(calls).toEqual([
      `unregister:${scriptIds(SHOP).relay}`,
      `register:${bothIds(SHOP).join(',')}`,
    ]);
  });

  it.each(BROAD)('refuses the broad pattern %j', async (pattern) => {
    const { deps } = fakeDeps([pattern]);
    await expect(enableRecording(deps, pattern)).rejects.toThrow(/one site/);
    expect(deps.register).not.toHaveBeenCalled();
  });

  it('refuses a site the extension has no access to', async () => {
    const { deps } = fakeDeps(['https://other.example/*']);
    await expect(enableRecording(deps, SHOP)).rejects.toThrow(/access/);
    expect(deps.register).not.toHaveBeenCalled();
  });

  it('registers only the one site when access is set to all sites', async () => {
    const { deps, state } = fakeDeps(['https://*/*', 'http://*/*']);
    await enableRecording(deps, SHOP);
    expect(state.registered.sort()).toEqual(bothIds(SHOP).sort());
  });
});

describe('disableRecording', () => {
  it('removes the scripts before the site access', async () => {
    const { deps, state, calls } = fakeDeps([SHOP], bothIds(SHOP));

    const result = await disableRecording(deps, SHOP);

    expect(calls).toEqual([
      `unregister:${bothIds(SHOP).join(',')}`,
      `remove:${SHOP}`,
    ]);
    expect(result).toEqual({ accessRemoved: true });
    expect(state.registered).toEqual([]);
    expect(state.granted).toEqual([]);
  });

  it('still turns recording off when Chrome keeps the access', async () => {
    const { deps, state } = fakeDeps(['https://*/*'], bothIds(SHOP));
    deps.removeOrigin.mockImplementation(() => Promise.resolve(false));

    const result = await disableRecording(deps, SHOP);

    expect(result).toEqual({ accessRemoved: false });
    expect(state.registered).toEqual([]);
  });

  it('still turns recording off when removing access fails', async () => {
    const { deps, state } = fakeDeps([SHOP], bothIds(SHOP));
    deps.removeOrigin.mockImplementation(() =>
      Promise.reject(new Error('required permission')),
    );

    await expect(disableRecording(deps, SHOP)).resolves.toEqual({
      accessRemoved: false,
    });
    expect(state.registered).toEqual([]);
  });

  it('is safe to call when recording is already off', async () => {
    const { deps } = fakeDeps();
    await disableRecording(deps, SHOP);
    expect(deps.unregister).not.toHaveBeenCalled();
  });
});

describe('syncRecording', () => {
  it('registers granted sites and ignores "On all sites"', async () => {
    const { deps, state } = fakeDeps([
      'https://*/*',
      'http://*/*',
      '*://*/*',
      'https://*.example.com/*',
      SHOP,
    ]);

    await syncRecording(deps);

    expect(state.registered.sort()).toEqual(bothIds(SHOP).sort());
  });

  it('unregisters scripts after access was removed in chrome://extensions', async () => {
    const { deps, state } = fakeDeps([], bothIds(SHOP));
    await syncRecording(deps);
    expect(state.registered).toEqual([]);
  });

  it('makes no calls when nothing changed', async () => {
    const { deps } = fakeDeps([SHOP], bothIds(SHOP));
    await syncRecording(deps);
    expect(deps.register).not.toHaveBeenCalled();
    expect(deps.unregister).not.toHaveBeenCalled();
  });
});

describe('recordingState', () => {
  const target = recordingTarget('https://shop.example/');

  it('is off until the scripts are registered, even with site access', () => {
    expect(recordingState(target, false, false)).toEqual({
      state: 'off',
      host: 'shop.example',
    });
  });

  it('asks for a reload when the relay is not in the open page yet', () => {
    expect(recordingState(target, true, false)).toEqual({
      state: 'needs-reload',
      host: 'shop.example',
    });
  });

  it('is on when the relay answers', () => {
    expect(recordingState(target, true, true)).toEqual({
      state: 'on',
      host: 'shop.example',
    });
  });

  it('explains why recording is unavailable', () => {
    expect(
      recordingState(recordingTarget('chrome://settings'), false, false),
    ).toMatchObject({ state: 'unavailable' });
  });
});

describe('recordingView', () => {
  const URL = 'https://shop.example/cart?id=1';

  it('is off for a site that was never turned on', () => {
    expect(
      recordingView({
        url: URL,
        grantedOrigins: [],
        registeredIds: [],
        relayAnswered: false,
      }),
    ).toEqual({
      state: { state: 'off', host: 'shop.example' },
      pattern: SHOP,
      broadAccess: false,
    });
  });

  it('asks for a reload, then is on once the relay answers', () => {
    const input = {
      url: URL,
      grantedOrigins: [SHOP],
      registeredIds: bothIds(SHOP),
    };
    expect(recordingView({ ...input, relayAnswered: false }).state).toEqual({
      state: 'needs-reload',
      host: 'shop.example',
    });
    expect(recordingView({ ...input, relayAnswered: true }).state).toEqual({
      state: 'on',
      host: 'shop.example',
    });
  });

  it('says off as soon as access is removed, before scripts are unregistered', () => {
    const view = recordingView({
      url: URL,
      grantedOrigins: [],
      registeredIds: bothIds(SHOP),
      relayAnswered: true,
    });
    expect(view.state).toEqual({ state: 'off', host: 'shop.example' });
  });

  it('is off with "On all sites" access alone, and flags the broad access', () => {
    expect(
      recordingView({
        url: URL,
        grantedOrigins: ['https://*/*', 'http://*/*'],
        registeredIds: [],
        relayAnswered: false,
      }),
    ).toEqual({
      state: { state: 'off', host: 'shop.example' },
      pattern: SHOP,
      broadAccess: true,
    });
  });

  it('is on for a site turned on under "On all sites" access', () => {
    const view = recordingView({
      url: URL,
      grantedOrigins: ['https://*/*'],
      registeredIds: bothIds(SHOP),
      relayAnswered: true,
    });
    expect(view.state.state).toBe('on');
    expect(view.broadAccess).toBe(true);
  });

  it('is unavailable on pages that cannot be recorded', () => {
    const view = recordingView({
      url: 'chrome://extensions/',
      grantedOrigins: ['<all_urls>'],
      registeredIds: [],
      relayAnswered: false,
    });
    expect(view.state.state).toBe('unavailable');
    expect(view.pattern).toBeNull();
    expect(view.broadAccess).toBe(true);
  });
});
