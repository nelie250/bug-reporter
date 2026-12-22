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
 * Compares granted host access with registered scripts. Every exact origin
 * that is granted gets both scripts; broad patterns are ignored. Scripts for
 * sites no longer granted are removed, and so is a half-registered pair,
 * which is then registered again.
 */
export function planSync(
  grantedOrigins: readonly string[],
  registeredIds: readonly string[],
): SyncPlan {
  const wanted = new Set(grantedOrigins.filter(isExactOriginPattern));
  const ours = registeredIds.filter((id) => patternFromScriptId(id) !== null);

  const unregister = ours.filter((id) => {
    const pattern = patternFromScriptId(id);
    return (
      pattern === null ||
      !wanted.has(pattern) ||
      !isRegistered(pattern, registeredIds)
    );
  });
  const register = [...wanted].filter(
    (pattern) => !isRegistered(pattern, registeredIds),
  );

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

/** Registers both scripts for one site, unless they already are. */
export async function enableRecording(
  deps: RecordingDeps,
  pattern: string,
): Promise<void> {
  if (!isExactOriginPattern(pattern)) {
    throw new Error('Recording can only be turned on for one site at a time.');
  }
  const registered = await deps.getRegisteredIds();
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
