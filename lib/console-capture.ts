import type { RawConsoleEvent } from './console-entry.ts';
import { CONSOLE_EVENT_NAME } from './console-constants.ts';
import { describeError, serializeArgs } from './console-serialize.ts';

/** The parts of the page's window the capture uses. */
export interface CaptureWindow {
  console: { error: (...data: unknown[]) => void };
  addEventListener: (type: string, listener: (event: Event) => void) => void;
  removeEventListener: (type: string, listener: (event: Event) => void) => void;
  ErrorEvent: typeof ErrorEvent;
  Node: typeof Node;
}

export interface CaptureOptions {
  now?: () => number;
}

/**
 * Records console.error calls, uncaught errors and unhandled rejections in
 * the page's own JavaScript world, and hands each to `emit`.
 *
 * The page must behave as before:
 * - the original console.error always runs, with the same `this` and the
 *   same arguments, and its return value is passed back, even when
 *   recording throws;
 * - the listeners never call preventDefault or stopPropagation, so the
 *   page's own error handlers and DevTools' "Uncaught" messages still work;
 * - resource load errors (a broken <img> or <script>) are ignored.
 *
 * Returns a function that undoes the capture.
 */
export function installConsoleCapture(
  win: CaptureWindow,
  emit: (event: RawConsoleEvent) => void,
  options: CaptureOptions = {},
): () => void {
  const now = options.now ?? Date.now;
  // Kept now, before the page can replace them.
  const apply = Reflect.apply;
  const NativeError = Error;
  const original = win.console.error;
  const isNode = (value: object): boolean => value instanceof win.Node;
  let busy = false;

  const record = (build: () => RawConsoleEvent | null): void => {
    // Something we call may log an error itself: do not record that.
    if (busy) {
      return;
    }
    busy = true;
    try {
      const event = build();
      if (event) {
        emit(event);
      }
    } catch {
      // Recording must never break the page.
    } finally {
      busy = false;
    }
  };

  function error(this: unknown, ...args: unknown[]): unknown {
    // Made here so its stack starts at this wrapper; formatted only if used.
    let site: Error | null = null;
    try {
      site = new NativeError();
    } catch {
      site = null;
    }
    record(() => {
      const thrown = args.map((arg) => describeError(arg)).find(Boolean);
      return {
        kind: 'console.error',
        message: serializeArgs(args, { isNode }),
        stack: thrown?.stack ?? (site ? callerStack(site) : null),
        at: now(),
      };
    });
    const result: unknown = apply(original, this, args);
    return result;
  }

  const onError = (event: Event): void => {
    record(() => {
      if (!(event instanceof win.ErrorEvent)) {
        return null;
      }
      const thrown = describeError(event.error);
      const where = event.filename
        ? `at ${event.filename}:${event.lineno}:${event.colno}`
        : null;
      return {
        kind: 'error',
        message:
          thrown?.message ??
          (event.message || serializeArgs([event.error], { isNode })),
        stack: thrown?.stack ?? where,
        at: now(),
      };
    });
  };

  const onRejection = (event: Event): void => {
    record(() => {
      const reason: unknown = Reflect.get(event, 'reason');
      const thrown = describeError(reason);
      return {
        kind: 'unhandledrejection',
        message: thrown?.message ?? serializeArgs([reason], { isNode }),
        stack: thrown?.stack ?? null,
        at: now(),
      };
    });
  };

  win.console.error = error;
  win.addEventListener('error', onError);
  win.addEventListener('unhandledrejection', onRejection);

  return () => {
    if (win.console.error === error) {
      win.console.error = original;
    }
    win.removeEventListener('error', onError);
    win.removeEventListener('unhandledrejection', onRejection);
  };
}

/**
 * Where console.error was called from. `site` was created in the wrapper, so
 * its stack is "Error", then the wrapper, then the caller: drop the first two
 * lines.
 */
export function callerStack(site: Error): string | null {
  const stack = site.stack;
  if (typeof stack !== 'string') {
    return null;
  }
  return stack.split('\n').slice(2).join('\n') || null;
}

/** The parts of the page's window the emitter uses. */
export interface EmitWindow extends EventTarget {
  CustomEvent: typeof CustomEvent;
  JSON: JSON;
}

/**
 * Sends each event to the isolated-world relay as a DOM event on `window`.
 * The detail is a JSON string, because objects created in the page's world
 * arrive as null in the isolated world.
 *
 * `dispatchEvent`, `CustomEvent` and `JSON.stringify` are kept when this
 * runs, at document_start, before any page script, so a page that replaces
 * them later cannot change how events are sent. The page can still listen to
 * the event or send fake ones: the relay treats every event as untrusted.
 */
export function createPageEmitter(
  win: EmitWindow,
): (event: RawConsoleEvent) => void {
  const apply = Reflect.apply;
  const dispatch: unknown = Reflect.get(win, 'dispatchEvent');
  const stringify: unknown = Reflect.get(win.JSON, 'stringify');
  const Custom = win.CustomEvent;
  const json = win.JSON;

  return (event) => {
    if (typeof dispatch !== 'function' || typeof stringify !== 'function') {
      return;
    }
    const detail: unknown = apply(stringify, json, [event]);
    if (typeof detail !== 'string') {
      return;
    }
    apply(dispatch, win, [new Custom(CONSOLE_EVENT_NAME, { detail })]);
  };
}
