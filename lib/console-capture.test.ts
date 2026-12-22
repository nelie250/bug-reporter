// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  callerStack,
  createPageEmitter,
  installConsoleCapture,
  type CaptureWindow,
} from './console-capture.ts';
import {
  CONSOLE_EVENT_NAME,
  decodeConsoleEvent,
  type RawConsoleEvent,
} from './console-entry.ts';
import { createConsoleRelay } from './console-relay.ts';

const NOW = 1_700_000_000_000;
const cleanups: (() => void)[] = [];

afterEach(() => {
  while (cleanups.length > 0) {
    cleanups.pop()?.();
  }
  vi.unstubAllGlobals();
});

/** A page window whose console.error records how it was called. */
function setup(options: { emit?: (event: RawConsoleEvent) => void } = {}) {
  const received: { self: unknown; args: unknown[] }[] = [];
  const original = vi.fn(function (this: unknown, ...args: unknown[]) {
    received.push({ self: this, args });
    return 'original result';
  });
  const pageConsole = { error: original };
  const win: CaptureWindow = {
    console: pageConsole,
    addEventListener: (type, listener) => {
      window.addEventListener(type, listener);
    },
    removeEventListener: (type, listener) => {
      window.removeEventListener(type, listener);
    },
    ErrorEvent: window.ErrorEvent,
    Node: window.Node,
  };
  const events: RawConsoleEvent[] = [];
  const emit = vi.fn(
    options.emit ??
      ((event: RawConsoleEvent) => {
        events.push(event);
      }),
  );
  const uninstall = installConsoleCapture(win, emit, { now: () => NOW });
  cleanups.push(uninstall);
  return { win, pageConsole, original, received, events, emit, uninstall };
}

function rejection(reason: unknown): Event {
  const event = new Event('unhandledrejection', { cancelable: true });
  Object.defineProperty(event, 'reason', { value: reason });
  return event;
}

describe('installConsoleCapture: console.error still behaves normally', () => {
  it('passes the identical arguments and `this` to the original', () => {
    const { win, pageConsole, received } = setup();
    const payload = { id: 1 };
    const error = new Error('boom');

    win.console.error('Save failed', payload, error);

    expect(received).toHaveLength(1);
    expect(received[0]?.self).toBe(pageConsole);
    expect(received[0]?.args).toHaveLength(3);
    expect(received[0]?.args[0]).toBe('Save failed');
    expect(received[0]?.args[1]).toBe(payload);
    expect(received[0]?.args[2]).toBe(error);
  });

  it('keeps a different `this` and passes the return value back', () => {
    const { win, received } = setup();
    const other = { name: 'other' };

    const result: unknown = Reflect.apply(win.console.error, other, ['x']);

    expect(received[0]?.self).toBe(other);
    expect(result).toBe('original result');
  });

  it('calls the original with no arguments too', () => {
    const { win, received } = setup();
    win.console.error();
    expect(received[0]?.args).toEqual([]);
  });

  it('records the message and where it was logged from', () => {
    const { win, events } = setup();

    win.console.error('Save failed', { id: 1 });

    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      kind: 'console.error',
      message: 'Save failed {id: 1}',
      at: NOW,
    });
    expect(events[0]?.stack ?? '').not.toMatch(/^Error/);
  });

  it('uses the stack of an Error passed to console.error', () => {
    const { win, events } = setup();
    const error = new TypeError('bad');
    win.console.error('Wrapped:', error);
    expect(events[0]?.stack).toBe(error.stack);
    expect(events[0]?.message).toBe('Wrapped: TypeError: bad');
  });

  it('still calls the original when recording throws', () => {
    const { win, original } = setup({
      emit: () => {
        throw new Error('relay broke');
      },
    });

    expect(() => win.console.error('x')).not.toThrow();
    expect(original).toHaveBeenCalledWith('x');
  });

  it('still calls the original when the page replaced Error', () => {
    const { win, original, events } = setup();
    vi.stubGlobal('Error', function HostileError() {
      throw new TypeError('no errors for you');
    });

    expect(() => win.console.error('x')).not.toThrow();
    expect(original).toHaveBeenCalledWith('x');
    expect(events).toHaveLength(1);
  });

  it('still calls the original for arguments that cannot be read', () => {
    const { win, original, events } = setup();
    const hostile = new Proxy(
      {},
      {
        ownKeys() {
          throw new Error('trap');
        },
        getPrototypeOf() {
          throw new Error('trap');
        },
      },
    );

    win.console.error(hostile);

    // toBe compares identity; a deep comparison would trip the traps.
    expect(original.mock.calls[0]?.[0]).toBe(hostile);
    expect(events[0]?.message).toBe('[unreadable]');
  });

  it('does not record errors logged while recording', () => {
    let inner: (() => void) | null = null;
    const { win, original, emit } = setup({
      emit: () => {
        inner?.();
      },
    });
    inner = () => win.console.error('logged by the relay');

    win.console.error('first');

    expect(emit).toHaveBeenCalledTimes(1);
    expect(original).toHaveBeenCalledTimes(2);
  });
});

describe('installConsoleCapture: page error handlers still run', () => {
  it('records an uncaught error and lets the page see it', () => {
    const { events } = setup();
    const pageListener = vi.fn();
    window.addEventListener('error', pageListener);
    cleanups.push(() => window.removeEventListener('error', pageListener));
    const error = new TypeError('total is undefined');
    const event = new ErrorEvent('error', {
      error,
      message: 'Uncaught TypeError: total is undefined',
      filename: 'https://shop.example/app.js',
      lineno: 3,
      colno: 7,
      cancelable: true,
    });

    window.dispatchEvent(event);

    expect(pageListener).toHaveBeenCalledWith(event);
    expect(event.defaultPrevented).toBe(false);
    expect(events).toEqual([
      {
        kind: 'error',
        message: 'TypeError: total is undefined',
        stack: error.stack,
        at: NOW,
      },
    ]);
  });

  it('lets a page listener added after ours run too', () => {
    setup();
    const late = vi.fn();
    window.addEventListener('error', late);
    cleanups.push(() => window.removeEventListener('error', late));

    window.dispatchEvent(new ErrorEvent('error', { message: 'x' }));

    expect(late).toHaveBeenCalledTimes(1);
  });

  it('uses the file and line when the error object is missing', () => {
    const { events } = setup();
    window.dispatchEvent(
      new ErrorEvent('error', {
        message: 'Script error.',
        filename: 'https://cdn.example/lib.js',
        lineno: 1,
        colno: 2,
      }),
    );
    expect(events[0]).toMatchObject({
      message: 'Script error.',
      stack: 'at https://cdn.example/lib.js:1:2',
    });
  });

  it('ignores resource load errors, which are plain events', () => {
    const { events } = setup();
    window.dispatchEvent(new Event('error'));
    expect(events).toEqual([]);
  });

  it('records an unhandled rejection without preventing the default', () => {
    const { events } = setup();
    const pageListener = vi.fn();
    window.addEventListener('unhandledrejection', pageListener);
    cleanups.push(() =>
      window.removeEventListener('unhandledrejection', pageListener),
    );
    const event = rejection(new Error('fetch failed'));

    window.dispatchEvent(event);

    expect(pageListener).toHaveBeenCalledTimes(1);
    expect(event.defaultPrevented).toBe(false);
    expect(events[0]).toMatchObject({
      kind: 'unhandledrejection',
      message: 'Error: fetch failed',
    });
  });

  it('serialises a rejection reason that is not an Error', () => {
    const { events } = setup();
    window.dispatchEvent(rejection({ code: 503, retry: false }));
    window.dispatchEvent(rejection(undefined));
    expect(events.map((event) => event.message)).toEqual([
      '{code: 503, retry: false}',
      'undefined',
    ]);
    expect(events[0]?.stack).toBeNull();
  });
});

describe('installConsoleCapture: uninstall', () => {
  it('restores console.error and stops listening', () => {
    const { win, original, events, uninstall } = setup();

    uninstall();
    win.console.error('after');
    window.dispatchEvent(new ErrorEvent('error', { message: 'x' }));

    expect(win.console.error).toBe(original);
    expect(events).toEqual([]);
  });

  it('keeps a console.error the page set later', () => {
    const { win, uninstall } = setup();
    const pageOwn = vi.fn();
    win.console.error = pageOwn;

    uninstall();

    expect(win.console.error).toBe(pageOwn);
  });
});

describe('callerStack', () => {
  it('drops the "Error" line and the wrapper frame', () => {
    const site = new Error();
    site.stack = 'Error\n    at error (main.js:1:1)\n    at save (app.js:5:3)';
    expect(callerStack(site)).toBe('    at save (app.js:5:3)');
  });

  it('returns null without a stack', () => {
    const site = new Error();
    site.stack = 'Error\n    at error (main.js:1:1)';
    expect(callerStack(site)).toBeNull();
  });
});

/** The real jsdom window; the test global `window` is not an EventTarget. */
function realWindow(): Window & typeof globalThis {
  const win = document.defaultView;
  if (!win) {
    throw new Error('jsdom has no window.');
  }
  return win;
}

describe('createPageEmitter', () => {
  const sample: RawConsoleEvent = {
    kind: 'console.error',
    message: 'Boom',
    stack: 'at app.js:1:1',
    at: NOW,
  };

  function listen(): unknown[] {
    const details: unknown[] = [];
    const listener = (event: Event): void => {
      details.push(Reflect.get(event, 'detail'));
    };
    const win = realWindow();
    win.addEventListener(CONSOLE_EVENT_NAME, listener);
    cleanups.push(() => {
      win.removeEventListener(CONSOLE_EVENT_NAME, listener);
    });
    return details;
  }

  it('sends a JSON string the relay can read back', () => {
    const details = listen();
    createPageEmitter(realWindow())(sample);
    expect(details).toHaveLength(1);
    expect(typeof details[0]).toBe('string');
    expect(decodeConsoleEvent(details[0])).toEqual(sample);
  });

  it('keeps working after the page replaces what it uses', () => {
    const details = listen();
    const win = realWindow();
    const emit = createPageEmitter(win);

    const spies = [
      vi.spyOn(win, 'dispatchEvent').mockReturnValue(false),
      vi
        .spyOn(win.EventTarget.prototype, 'dispatchEvent')
        .mockReturnValue(false),
      vi.spyOn(win.JSON, 'stringify').mockReturnValue('"fake"'),
    ];
    const SavedCustomEvent = win.CustomEvent;
    cleanups.push(() => {
      spies.forEach((spy) => {
        spy.mockRestore();
      });
      win.CustomEvent = SavedCustomEvent;
    });
    class FakeCustomEvent<T> extends SavedCustomEvent<T> {
      constructor(_type: string, init?: CustomEventInit<T>) {
        super('fake', init);
      }
    }
    win.CustomEvent = FakeCustomEvent;

    emit(sample);
    expect(details).toHaveLength(1);
    expect(decodeConsoleEvent(details[0])).toEqual(sample);
  });
});

describe('main world to relay', () => {
  it('delivers a console.error call to the relay, redacted', () => {
    const win = realWindow();
    const relay = createConsoleRelay('id');
    const listener = (event: Event): void => {
      relay.onPageEvent(Reflect.get(event, 'detail'));
    };
    win.addEventListener(CONSOLE_EVENT_NAME, listener);
    cleanups.push(() => {
      win.removeEventListener(CONSOLE_EVENT_NAME, listener);
    });

    const original = vi.fn();
    const restoreConsole = win.console.error;
    win.console.error = original;
    cleanups.push(() => {
      win.console.error = restoreConsole;
    });

    cleanups.push(
      installConsoleCapture(win, createPageEmitter(win), {
        now: () => NOW,
      }),
    );
    win.console.error('Login failed for ada@example.com');

    expect(original).toHaveBeenCalledWith('Login failed for ada@example.com');
    const reply = relay.onMessage({ type: 'get-console-errors' }, { id: 'id' });
    expect(reply?.errors).toEqual([
      expect.objectContaining({
        kind: 'console.error',
        message: 'Login failed for [email]',
        at: NOW,
        count: 1,
      }),
    ]);
  });
});
