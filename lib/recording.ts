import { getRestriction } from './restricted.ts';

/** Served paths of the two scripts registered for a recorded site. */
export const RELAY_SCRIPT = '/console-relay.js';
export const MAIN_SCRIPT = '/console-main.js';

const RELAY_PREFIX = 'bug-reporter-relay:';
const MAIN_PREFIX = 'bug-reporter-main:';

/** One exact origin: http or https, a host without "*", any port, path "/*". */
const EXACT_ORIGIN_PATTERN = /^https?:\/\/[^/*]+\/\*$/;

export type RecordingTarget =
  { ok: true; pattern: string; host: string } | { ok: false; reason: string };

/**
 * The host permission pattern for recording on the page at `url`, such as
 * `https://shop.example/*`. A non-default port is kept, so recording on
 * localhost:3000 does not cover localhost:8080.
 */
export function recordingTarget(url: string | undefined): RecordingTarget {
  const restriction = getRestriction(url, { fileAccessAllowed: true });
  if (restriction) {
    return { ok: false, reason: restriction.message };
  }

  let parsed: URL;
  try {
    parsed = new URL(url ?? '');
  } catch {
    return {
      ok: false,
      reason: 'Open a website to record its console errors.',
    };
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return {
      ok: false,
      reason: 'Console recording works on websites only (http and https).',
    };
  }

  return {
    ok: true,
    pattern: `${parsed.protocol}//${parsed.host}/*`,
    host: parsed.host,
  };
}

/**
 * True only for one exact origin. Broad patterns such as `https://*\/*`,
 * `*://*\/*`, `https://*.example.com/*` or `<all_urls>` are false: scripts are
 * never registered for them, even if the tester gave the extension access to
 * all sites in chrome://extensions.
 */
export function isExactOriginPattern(pattern: string): boolean {
  return EXACT_ORIGIN_PATTERN.test(pattern);
}

/**
 * True when one granted host permission pattern gives access to `site`, an
 * exact origin pattern. Granted patterns may be broad: `<all_urls>`,
 * `*://*\/*`, `https://*.example.com/*`. A granted pattern without a port
 * covers every port; one with a port covers only that port.
 */
export function covers(granted: string, site: string): boolean {
  const target = parsePattern(site);
  if (!target || target.host.includes('*') || target.scheme === '*') {
    return false;
  }
  if (granted === '<all_urls>') {
    return true;
  }
  const grant = parsePattern(granted);
  if (!grant) {
    return false;
  }

  const schemeOk = grant.scheme === '*' || grant.scheme === target.scheme;
  const portOk =
    grant.port === null || grant.port === '*' || grant.port === target.port;
  let hostOk: boolean;
  if (grant.host === '*') {
    hostOk = true;
  } else if (grant.host.startsWith('*.')) {
    const domain = grant.host.slice(2);
    hostOk = target.host === domain || target.host.endsWith(`.${domain}`);
  } else {
    hostOk = grant.host === target.host;
  }
  return schemeOk && hostOk && portOk;
}

/** True when any granted pattern gives access to `site`. */
export function isCoveredBy(
  site: string,
  grantedOrigins: readonly string[],
): boolean {
  return grantedOrigins.some((granted) => covers(granted, site));
}

interface ParsedPattern {
  scheme: string;
  host: string;
  port: string | null;
}

const PATTERN_PARTS = /^(\*|[a-z][a-z0-9+.-]*):\/\/([^/]*)\/.*$/i;
const HOST_AND_PORT = /^(\[[^\]]*\]|[^:]*)(?::(\d+|\*))?$/;

function parsePattern(pattern: string): ParsedPattern | null {
  const parts = PATTERN_PARTS.exec(pattern);
  if (!parts?.[1] || !parts[2]) {
    return null;
  }
  const hostAndPort = HOST_AND_PORT.exec(parts[2]);
  if (!hostAndPort?.[1]) {
    return null;
  }
  return {
    scheme: parts[1].toLowerCase(),
    host: hostAndPort[1].toLowerCase(),
    port: hostAndPort[2] ?? null,
  };
}

/** True when granted access covers more than single sites. */
export function hasBroadAccess(grantedOrigins: readonly string[]): boolean {
  return grantedOrigins.some((origin) => !isExactOriginPattern(origin));
}

/** A content script registration, in the shape chrome.scripting expects. */
export interface ScriptRegistration {
  id: string;
  js: string[];
  matches: string[];
  runAt: 'document_start';
  world: 'ISOLATED' | 'MAIN';
  allFrames: false;
  persistAcrossSessions: true;
}

export function scriptIds(pattern: string): { relay: string; main: string } {
  return {
    relay: `${RELAY_PREFIX}${pattern}`,
    main: `${MAIN_PREFIX}${pattern}`,
  };
}

/**
 * The two scripts for one site: the isolated relay first, then the
 * main-world capture, both at document_start in the top frame only.
 */
export function scriptsFor(pattern: string): ScriptRegistration[] {
  if (!isExactOriginPattern(pattern)) {
    throw new Error(`Not a single site: ${pattern}`);
  }
  const ids = scriptIds(pattern);
  const script = (
    id: string,
    file: string,
    world: ScriptRegistration['world'],
  ): ScriptRegistration => ({
    id,
    js: [file],
    matches: [pattern],
    runAt: 'document_start',
    world,
    allFrames: false,
    persistAcrossSessions: true,
  });
  return [
    script(ids.relay, RELAY_SCRIPT, 'ISOLATED'),
    script(ids.main, MAIN_SCRIPT, 'MAIN'),
  ];
}

/** The site a script id belongs to, or null for ids that are not ours. */
export function patternFromScriptId(id: string): string | null {
  for (const prefix of [RELAY_PREFIX, MAIN_PREFIX]) {
    if (id.startsWith(prefix)) {
      return id.slice(prefix.length);
    }
  }
  return null;
}

/** True when both scripts for the site are registered. */
export function isRegistered(
  pattern: string,
  registeredIds: readonly string[],
): boolean {
  const ids = scriptIds(pattern);
  return registeredIds.includes(ids.relay) && registeredIds.includes(ids.main);
}

export interface SyncPlan {
  /** Sites whose two scripts must be registered. */
  register: string[];
  /** Script ids to remove. */
  unregister: string[];
}

/**
 * Compares granted host access with registered scripts.
 *
 * - Every exact origin that is granted gets both scripts. Broad patterns
 *   (such as "On all sites") never cause a registration.
 * - Scripts already registered for an exact origin stay while granted access
 *   still covers it, even if only through a broad pattern. That is the case
 *   when the tester turned recording on for one site while the extension had
 *   access to all sites: Chrome then does not list the site separately.
 * - Everything else of ours is removed: scripts for sites no longer covered,
 *   scripts for a broad pattern, and half-registered pairs, which are then
 *   registered again if still wanted.
 */
export function planSync(
  grantedOrigins: readonly string[],
  registeredIds: readonly string[],
): SyncPlan {
  const granted = new Set(grantedOrigins.filter(isExactOriginPattern));
  const keep = (pattern: string): boolean =>
    isExactOriginPattern(pattern) &&
    isRegistered(pattern, registeredIds) &&
    isCoveredBy(pattern, grantedOrigins);

  const unregister = registeredIds.filter((id) => {
    const pattern = patternFromScriptId(id);
    return pattern !== null && !keep(pattern);
  });
  const register = [...granted].filter((pattern) => !keep(pattern));

  return { register, unregister };
}

/** Browser calls, passed in so the logic can be tested. */
export interface RecordingDeps {
  getGrantedOrigins: () => Promise<string[]>;
  getRegisteredIds: () => Promise<string[]>;
  register: (scripts: ScriptRegistration[]) => Promise<void>;
  unregister: (ids: string[]) => Promise<void>;
  removeOrigin: (pattern: string) => Promise<boolean>;
}

/**
 * Registers both scripts for one site, unless they already are. Refuses when
 * the extension has no access to the site.
 */
export async function enableRecording(
  deps: RecordingDeps,
  pattern: string,
): Promise<void> {
  if (!isExactOriginPattern(pattern)) {
    throw new Error('Recording can only be turned on for one site at a time.');
  }
  const [granted, registered] = await Promise.all([
    deps.getGrantedOrigins(),
    deps.getRegisteredIds(),
  ]);
  if (!isCoveredBy(pattern, granted)) {
    throw new Error(
      'Bug Reporter does not have access to this site. Allow access and try again.',
    );
  }
  if (isRegistered(pattern, registered)) {
    return;
  }
  const ids = scriptIds(pattern);
  const leftovers = registered.filter(
    (id) => id === ids.relay || id === ids.main,
  );
  if (leftovers.length > 0) {
    await deps.unregister(leftovers);
  }
  await deps.register(scriptsFor(pattern));
}

export interface DisableResult {
  /**
   * False when Chrome kept the access, for example because it was granted
   * for all sites in chrome://extensions. Recording is off either way.
   */
  accessRemoved: boolean;
}

/**
 * Turns recording off for one site: removes its scripts first, so recording
 * stops even if removing the access fails, then removes the site access.
 */
export async function disableRecording(
  deps: RecordingDeps,
  pattern: string,
): Promise<DisableResult> {
  const ids = scriptIds(pattern);
  const registered = await deps.getRegisteredIds();
  const present = registered.filter(
    (id) => id === ids.relay || id === ids.main,
  );
  if (present.length > 0) {
    await deps.unregister(present);
  }

  if (!isExactOriginPattern(pattern)) {
    return { accessRemoved: false };
  }
  try {
    return { accessRemoved: await deps.removeOrigin(pattern) };
  } catch {
    return { accessRemoved: false };
  }
}

/**
 * Brings registered scripts in line with granted access. Runs at browser
 * start, after install or update, and when access is added or removed.
 */
export async function syncRecording(deps: RecordingDeps): Promise<SyncPlan> {
  const [granted, registered] = await Promise.all([
    deps.getGrantedOrigins(),
    deps.getRegisteredIds(),
  ]);
  const plan = planSync(granted, registered);
  if (plan.unregister.length > 0) {
    await deps.unregister(plan.unregister);
  }
  if (plan.register.length > 0) {
    await deps.register(plan.register.flatMap(scriptsFor));
  }
  return plan;
}

export type RecordingState =
  | { state: 'unavailable'; reason: string }
  | { state: 'off'; host: string }
  | { state: 'needs-reload'; host: string }
  | { state: 'on'; host: string };

/**
 * What the popup shows. Recording is on only when the site's scripts are
 * registered; access alone (for example "On all sites") does not count.
 */
export function recordingState(
  target: RecordingTarget,
  registered: boolean,
  relayAnswered: boolean,
): RecordingState {
  if (!target.ok) {
    return { state: 'unavailable', reason: target.reason };
  }
  if (!registered) {
    return { state: 'off', host: target.host };
  }
  return relayAnswered
    ? { state: 'on', host: target.host }
    : { state: 'needs-reload', host: target.host };
}

/** Everything the popup shows about recording for the current tab. */
export interface RecordingView {
  state: RecordingState;
  /** The site's pattern, or null when recording is unavailable here. */
  pattern: string | null;
  /** True when site access is set to all sites or a wildcard domain. */
  broadAccess: boolean;
}

/**
 * Works out the popup's view from what the browser reports. Recording counts
 * as on only when both scripts are registered and Chrome still gives access
 * to the site: just after access is removed in chrome://extensions the
 * scripts may not be unregistered yet, and the popup must already say off.
 */
export function recordingView(input: {
  url: string | undefined;
  grantedOrigins: readonly string[];
  registeredIds: readonly string[];
  relayAnswered: boolean;
}): RecordingView {
  const target = recordingTarget(input.url);
  const broadAccess = hasBroadAccess(input.grantedOrigins);
  if (!target.ok) {
    return {
      state: recordingState(target, false, false),
      pattern: null,
      broadAccess,
    };
  }
  const registered =
    isRegistered(target.pattern, input.registeredIds) &&
    isCoveredBy(target.pattern, input.grantedOrigins);
  return {
    state: recordingState(target, registered, input.relayAnswered),
    pattern: target.pattern,
    broadAccess,
  };
}
