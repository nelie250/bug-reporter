// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  findPickerTarget,
  startManagedPicker,
  startPicker,
  type HitTest,
  type PickerOptions,
  type PickerSession,
} from './picker.ts';

interface FakeFrames {
  flush(): void;
  pending(): number;
}

let frames: FakeFrames = {
  flush() {},
  pending() {
    return 0;
  },
};

const trackedSessions: PickerSession[] = [];

function startTrackedPicker(options: PickerOptions = {}): PickerSession {
  const session = startPicker(options);
  trackedSessions.push(session);
  return session;
}

function installFakeFrames(win: Window): FakeFrames {
  let nextId = 1;
  const callbacks = new Map<number, FrameRequestCallback>();

  win.requestAnimationFrame = (callback) => {
    const id = nextId;
    nextId += 1;
    callbacks.set(id, callback);
    return id;
  };
  win.cancelAnimationFrame = (id) => {
    callbacks.delete(id);
  };

  return {
    flush() {
      const pending = Array.from(callbacks.values());
      callbacks.clear();

      for (const callback of pending) {
        callback(0);
      }
    },
    pending() {
      return callbacks.size;
    },
  };
}

function setRect(
  element: Element,
  left: number,
  top: number,
  width: number,
  height: number,
): void {
  const right = left + width;
  const bottom = top + height;

  Object.defineProperty(element, 'getBoundingClientRect', {
    configurable: true,
    value: () => ({
      x: left,
      y: top,
      left,
      top,
      width,
      height,
      right,
      bottom,
      toJSON: () => ({}),
    }),
  });
}

interface ScrollState {
  scrollTop: number;
  scrollLeft: number;
}

interface ScrollOptions {
  overflowX?: string;
  overflowY?: string;
  scrollHeight?: number;
  clientHeight?: number;
  scrollWidth?: number;
  clientWidth?: number;
  scrollTop?: number;
  scrollLeft?: number;
}

function makeScrollable(
  element: HTMLElement,
  options: ScrollOptions,
): ScrollState {
  const state: ScrollState = {
    scrollTop: options.scrollTop ?? 0,
    scrollLeft: options.scrollLeft ?? 0,
  };

  if (options.overflowX !== undefined) {
    element.style.overflowX = options.overflowX;
  }

  if (options.overflowY !== undefined) {
    element.style.overflowY = options.overflowY;
  }

  Object.defineProperties(element, {
    scrollHeight: {
      configurable: true,
      get: () => options.scrollHeight ?? 0,
    },
    clientHeight: {
      configurable: true,
      get: () => options.clientHeight ?? 0,
    },
    scrollWidth: {
      configurable: true,
      get: () => options.scrollWidth ?? 0,
    },
    clientWidth: {
      configurable: true,
      get: () => options.clientWidth ?? 0,
    },
    scrollTop: {
      configurable: true,
      get: () => state.scrollTop,
      set: (value: number) => {
        state.scrollTop = value;
      },
    },
    scrollLeft: {
      configurable: true,
      get: () => state.scrollLeft,
      set: (value: number) => {
        state.scrollLeft = value;
      },
    },
  });

  return state;
}

function mouseEvent(
  type: string,
  x: number,
  y: number,
  button = 0,
): MouseEvent {
  return new MouseEvent(type, {
    bubbles: true,
    cancelable: true,
    clientX: x,
    clientY: y,
    button,
  });
}

function dispatchPointerMove(
  target: EventTarget,
  x: number,
  y: number,
): MouseEvent {
  const event = mouseEvent('pointermove', x, y);
  target.dispatchEvent(event);
  return event;
}

function dispatchClick(target: EventTarget, x: number, y: number): MouseEvent {
  const event = mouseEvent('click', x, y);
  target.dispatchEvent(event);
  return event;
}

function dispatchEscape(target: EventTarget = document): KeyboardEvent {
  const event = new KeyboardEvent('keydown', {
    key: 'Escape',
    bubbles: true,
    cancelable: true,
  });
  target.dispatchEvent(event);
  return event;
}

function dispatchWheel(
  target: EventTarget,
  init: { x: number; y: number; deltaX?: number; deltaY?: number },
): MouseEvent {
  const event = mouseEvent('wheel', init.x, init.y);
  Object.defineProperty(event, 'deltaX', { value: init.deltaX ?? 0 });
  Object.defineProperty(event, 'deltaY', { value: init.deltaY ?? 0 });
  target.dispatchEvent(event);
  return event;
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

function hosts(kind?: 'picker' | 'result'): Element[] {
  const selector = kind
    ? `[data-bug-reporter="${kind}"]`
    : '[data-bug-reporter]';
  return Array.from(document.querySelectorAll(selector));
}

function singleHost(kind: 'picker' | 'result'): HTMLElement {
  const found = hosts(kind);
  expect(found).toHaveLength(1);
  const host = found[0];

  if (!(host instanceof HTMLElement)) {
    throw new Error(`Expected ${kind} host element`);
  }

  return host;
}

function highlightOf(host: HTMLElement): HTMLElement {
  const highlight = host.shadowRoot?.querySelector('.highlight');

  if (!(highlight instanceof HTMLElement)) {
    throw new Error('Expected highlight element');
  }

  return highlight;
}

function toastOf(host: HTMLElement): HTMLElement {
  const toast = host.shadowRoot?.querySelector('.toast');

  if (!(toast instanceof HTMLElement)) {
    throw new Error('Expected toast element');
  }

  return toast;
}

function setupTarget(): {
  target: HTMLButtonElement;
  hitTest: HitTest;
} {
  const target = document.createElement('button');
  target.id = 'target';
  target.type = 'button';
  document.body.append(target);
  setRect(target, 10, 20, 100, 30);

  return { target, hitTest: () => [target] };
}

beforeEach(() => {
  frames = installFakeFrames(window);
  document.body.innerHTML = '';
});

afterEach(() => {
  window.__bugReporterPicker?.stop();
  window.__bugReporterPicker = undefined;

  for (const session of trackedSessions) {
    session.stop();
  }
  trackedSessions.length = 0;

  for (const host of hosts()) {
    host.remove();
  }

  document.body.innerHTML = '';
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('findPickerTarget', () => {
  it('skips the overlay host and elements in its shadow root', () => {
    const target = document.createElement('button');
    document.body.append(target);

    const overlayHost = document.createElement('div');
    const shadow = overlayHost.attachShadow({ mode: 'open' });
    const highlight = document.createElement('div');
    shadow.append(highlight);
    document.documentElement.append(overlayHost);

    const result = findPickerTarget(
      document,
      () => [highlight, overlayHost, target],
      5,
      5,
      overlayHost,
    );

    expect(result).toBe(target);
  });

  it('returns null when only the overlay is hit', () => {
    const overlayHost = document.createElement('div');
    document.documentElement.append(overlayHost);

    expect(
      findPickerTarget(document, () => [overlayHost], 5, 5, overlayHost),
    ).toBeNull();
  });

  it('finds a visible disabled control with pointer-events none at the point', () => {
    const wrapper = document.createElement('div');
    const button = document.createElement('button');
    button.disabled = true;
    button.style.pointerEvents = 'none';
    wrapper.append(button);
    document.body.append(wrapper);
    setRect(button, 10, 10, 80, 30);

    expect(findPickerTarget(document, () => [wrapper], 20, 20)).toBe(button);
  });

  it('also matches aria-disabled controls with pointer-events none', () => {
    const wrapper = document.createElement('div');
    const control = document.createElement('div');
    control.setAttribute('aria-disabled', 'true');
    control.style.pointerEvents = 'none';
    wrapper.append(control);
    document.body.append(wrapper);
    setRect(control, 10, 10, 80, 30);

    expect(findPickerTarget(document, () => [wrapper], 20, 20)).toBe(control);
  });

  it('prefers the deepest disabled control at the point', () => {
    const wrapper = document.createElement('div');
    const outer = document.createElement('div');
    outer.setAttribute('aria-disabled', 'true');
    outer.style.pointerEvents = 'none';
    const inner = document.createElement('button');
    inner.disabled = true;
    inner.style.pointerEvents = 'none';
    outer.append(inner);
    wrapper.append(outer);
    document.body.append(wrapper);
    setRect(outer, 0, 0, 100, 100);
    setRect(inner, 10, 10, 50, 20);

    expect(findPickerTarget(document, () => [wrapper], 20, 15)).toBe(inner);
  });

  it('ignores disabled controls that are not at the point or are not visible', () => {
    const wrapper = document.createElement('div');
    const away = document.createElement('button');
    away.disabled = true;
    away.style.pointerEvents = 'none';
    const hidden = document.createElement('button');
    hidden.disabled = true;
    hidden.style.pointerEvents = 'none';
    hidden.style.visibility = 'hidden';
    const noPointerEvents = document.createElement('button');
    noPointerEvents.disabled = true;
    wrapper.append(away, hidden, noPointerEvents);
    document.body.append(wrapper);
    setRect(away, 200, 200, 50, 20);
    setRect(hidden, 10, 10, 50, 20);
    setRect(noPointerEvents, 10, 10, 50, 20);

    expect(findPickerTarget(document, () => [wrapper], 20, 15)).toBe(wrapper);
  });
});

describe('startPicker', () => {
  it('mounts one overlay host with a shadow root', () => {
    const { hitTest } = setupTarget();
    const session = startTrackedPicker({ doc: document, win: window, hitTest });

    const host = singleHost('picker');
    expect(host.shadowRoot).not.toBeNull();
    expect(highlightOf(host).style.display).toBe('none');

    session.stop();
    expect(hosts()).toHaveLength(0);
  });

  it('throws when no window is available', () => {
    const detachedDocument =
      document.implementation.createHTMLDocument('detached');

    expect(() => startPicker({ doc: detachedDocument })).toThrow(
      'Picker requires a window',
    );
  });

  it('updates the outline on pointer move, scroll and resize', () => {
    const { target } = setupTarget();
    const other = document.createElement('div');
    other.id = 'other';
    document.body.append(other);
    setRect(other, 40, 50, 60, 20);

    let currentTarget: Element = target;
    const session = startTrackedPicker({
      doc: document,
      win: window,
      hitTest: () => [currentTarget],
    });
    const host = singleHost('picker');
    const highlight = highlightOf(host);

    dispatchPointerMove(host, 15, 25);
    expect(frames.pending()).toBe(1);
    frames.flush();
    expect(highlight.style.display).toBe('block');
    expect(highlight.style.left).toBe('10px');
    expect(highlight.style.top).toBe('20px');
    expect(highlight.style.width).toBe('100px');
    expect(highlight.style.height).toBe('30px');

    setRect(target, 10, 90, 100, 30);
    const container = document.createElement('div');
    document.body.append(container);
    container.dispatchEvent(new Event('scroll'));
    expect(frames.pending()).toBe(1);
    frames.flush();
    expect(highlight.style.top).toBe('90px');

    currentTarget = other;
    container.dispatchEvent(new Event('scroll'));
    frames.flush();
    expect(highlight.style.left).toBe('40px');
    expect(highlight.style.top).toBe('50px');
    expect(highlight.style.width).toBe('60px');
    expect(highlight.style.height).toBe('20px');

    setRect(other, 45, 55, 60, 20);
    window.dispatchEvent(new Event('resize'));
    expect(frames.pending()).toBe(1);
    frames.flush();
    expect(highlight.style.left).toBe('45px');
    expect(highlight.style.top).toBe('55px');

    session.stop();
  });

  it('selects on click, not pointerdown, and blocks page click handlers in both phases', () => {
    const { target, hitTest } = setupTarget();
    const pageBubbleClick = vi.fn();
    const pageCaptureClick = vi.fn();
    const targetClick = vi.fn();
    document.addEventListener('click', pageBubbleClick);
    document.addEventListener('click', pageCaptureClick, true);
    target.addEventListener('click', targetClick);

    startTrackedPicker({ doc: document, win: window, hitTest });
    const host = singleHost('picker');

    host.dispatchEvent(mouseEvent('pointerdown', 15, 25));
    expect(hosts('picker')).toHaveLength(1);
    expect(hosts('result')).toHaveLength(0);

    const click = dispatchClick(host, 15, 25);

    expect(click.defaultPrevented).toBe(true);
    expect(hosts('picker')).toHaveLength(0);
    expect(pageBubbleClick).not.toHaveBeenCalled();
    expect(pageCaptureClick).not.toHaveBeenCalled();
    expect(targetClick).not.toHaveBeenCalled();

    const result = singleHost('result');
    expect(toastOf(result).textContent).toBe('Selected: #target');

    document.removeEventListener('click', pageBubbleClick);
    document.removeEventListener('click', pageCaptureClick, true);
    target.removeEventListener('click', targetClick);
  });

  it('blocks keyboard activation and focus changes while picking, but still cancels on Escape', () => {
    const { target, hitTest } = setupTarget();
    const pageKeyDown = vi.fn();
    const pageKeyUp = vi.fn();
    const pagePointerDown = vi.fn();
    const pageMouseDown = vi.fn();

    target.addEventListener('keydown', pageKeyDown);
    target.addEventListener('keyup', pageKeyUp);
    document.addEventListener('keydown', pageKeyDown);
    document.addEventListener('keyup', pageKeyUp);
    document.addEventListener('pointerdown', pagePointerDown, true);
    document.addEventListener('mousedown', pageMouseDown, true);
    target.addEventListener('pointerdown', pagePointerDown);
    target.addEventListener('mousedown', pageMouseDown);

    target.focus();
    expect(document.activeElement).toBe(target);

    startTrackedPicker({ doc: document, win: window, hitTest });
    const host = singleHost('picker');
    expect(document.activeElement).toBe(target);

    const enterDown = new KeyboardEvent('keydown', {
      key: 'Enter',
      code: 'Enter',
      bubbles: true,
      cancelable: true,
    });
    target.dispatchEvent(enterDown);
    expect(enterDown.defaultPrevented).toBe(true);

    const spaceDown = new KeyboardEvent('keydown', {
      key: ' ',
      code: 'Space',
      bubbles: true,
      cancelable: true,
    });
    const spaceUp = new KeyboardEvent('keyup', {
      key: ' ',
      code: 'Space',
      bubbles: true,
      cancelable: true,
    });
    target.dispatchEvent(spaceDown);
    target.dispatchEvent(spaceUp);
    expect(spaceDown.defaultPrevented).toBe(true);
    expect(spaceUp.defaultPrevented).toBe(true);

    const pointerDown = mouseEvent('pointerdown', 15, 25);
    const mouseDown = mouseEvent('mousedown', 15, 25);
    host.dispatchEvent(pointerDown);
    host.dispatchEvent(mouseDown);
    expect(pointerDown.defaultPrevented).toBe(true);
    expect(mouseDown.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(target);

    expect(pageKeyDown).not.toHaveBeenCalled();
    expect(pageKeyUp).not.toHaveBeenCalled();
    expect(pagePointerDown).not.toHaveBeenCalled();
    expect(pageMouseDown).not.toHaveBeenCalled();

    const escape = new KeyboardEvent('keydown', {
      key: 'Escape',
      code: 'Escape',
      bubbles: true,
      cancelable: true,
    });
    target.dispatchEvent(escape);
    expect(escape.defaultPrevented).toBe(true);
    expect(hosts()).toHaveLength(0);

    const enterAfterEscape = new KeyboardEvent('keydown', {
      key: 'Enter',
      code: 'Enter',
      bubbles: true,
      cancelable: true,
    });
    target.dispatchEvent(enterAfterEscape);
    expect(enterAfterEscape.defaultPrevented).toBe(false);
    expect(pageKeyDown).toHaveBeenCalled();

    target.removeEventListener('keydown', pageKeyDown);
    target.removeEventListener('keyup', pageKeyUp);
    document.removeEventListener('keydown', pageKeyDown);
    document.removeEventListener('keyup', pageKeyUp);
    document.removeEventListener('pointerdown', pagePointerDown, true);
    document.removeEventListener('mousedown', pageMouseDown, true);
    target.removeEventListener('pointerdown', pagePointerDown);
    target.removeEventListener('mousedown', pageMouseDown);
  });

  it('selects a disabled control that has pointer-events none', () => {
    const wrapper = document.createElement('div');
    const button = document.createElement('button');
    button.id = 'disabled-target';
    button.type = 'button';
    button.disabled = true;
    button.style.pointerEvents = 'none';
    wrapper.append(button);
    document.body.append(wrapper);
    setRect(wrapper, 0, 0, 200, 200);
    setRect(button, 10, 10, 80, 30);

    startManagedPicker(window, { doc: document, hitTest: () => [wrapper] });
    const host = singleHost('picker');
    dispatchClick(host, 20, 20);

    const result = singleHost('result');
    expect(toastOf(result).textContent).toBe('Selected: #disabled-target');
  });

  it('keeps picking when the hit test finds nothing', () => {
    startTrackedPicker({ doc: document, win: window, hitTest: () => [] });
    const host = singleHost('picker');

    dispatchClick(host, 15, 25);

    expect(hosts('picker')).toHaveLength(1);
    expect(hosts('result')).toHaveLength(0);
  });

  it('shows a fallback message when no selector can be built', () => {
    const detached = document.createElement('div');
    startTrackedPicker({
      doc: document,
      win: window,
      hitTest: () => [detached],
    });
    const host = singleHost('picker');

    dispatchClick(host, 15, 25);

    const result = singleHost('result');
    expect(toastOf(result).textContent).toBe(
      'Unable to create a selector for this element.',
    );
  });

  it('cancels on Escape and removes every listener and host', () => {
    const { hitTest } = setupTarget();
    const pagePointerMove = vi.fn();
    const pageClick = vi.fn();
    const pageKeyDown = vi.fn();
    document.addEventListener('pointermove', pagePointerMove);
    document.addEventListener('click', pageClick);
    document.addEventListener('keydown', pageKeyDown);

    startManagedPicker(window, { doc: document, hitTest });
    const host = singleHost('picker');
    dispatchPointerMove(host, 15, 25);
    expect(frames.pending()).toBe(1);

    const escape = dispatchEscape(document);

    expect(escape.defaultPrevented).toBe(true);
    expect(hosts()).toHaveLength(0);
    expect(window.__bugReporterPicker).toBeUndefined();
    expect(frames.pending()).toBe(0);

    const moveAfterEscape = dispatchPointerMove(document.body, 15, 25);
    expect(moveAfterEscape.defaultPrevented).toBe(false);
    expect(pagePointerMove).toHaveBeenCalledTimes(1);
    expect(frames.pending()).toBe(0);

    const clickAfterEscape = dispatchClick(document.body, 15, 25);
    expect(clickAfterEscape.defaultPrevented).toBe(false);
    expect(pageClick).toHaveBeenCalledTimes(1);
    expect(hosts('result')).toHaveLength(0);

    const enterAfterEscape = new KeyboardEvent('keydown', {
      key: 'Enter',
      code: 'Enter',
      bubbles: true,
      cancelable: true,
    });
    document.body.dispatchEvent(enterAfterEscape);
    expect(enterAfterEscape.defaultPrevented).toBe(false);
    expect(pageKeyDown).toHaveBeenCalledTimes(1);

    window.dispatchEvent(new Event('resize'));
    document.dispatchEvent(new Event('scroll'));
    expect(frames.pending()).toBe(0);

    const laterEscape = dispatchEscape(document);
    expect(laterEscape.defaultPrevented).toBe(false);

    document.removeEventListener('pointermove', pagePointerMove);
    document.removeEventListener('click', pageClick);
    document.removeEventListener('keydown', pageKeyDown);
  });

  it('observes hovered elements and disconnects on stop', () => {
    class FakeResizeObserver implements ResizeObserver {
      static instances: FakeResizeObserver[] = [];
      observed: Element[] = [];
      disconnected = false;
      private readonly callback: ResizeObserverCallback;

      constructor(callback: ResizeObserverCallback) {
        this.callback = callback;
        FakeResizeObserver.instances.push(this);
      }

      observe(target: Element): void {
        this.observed.push(target);
      }

      unobserve(target: Element): void {
        this.observed = this.observed.filter((item) => item !== target);
      }

      disconnect(): void {
        this.disconnected = true;
      }

      trigger(): void {
        this.callback([], this);
      }
    }

    vi.stubGlobal('ResizeObserver', FakeResizeObserver);
    const { target, hitTest } = setupTarget();
    const session = startTrackedPicker({
      doc: document,
      win: window,
      hitTest,
    });
    const host = singleHost('picker');

    dispatchPointerMove(host, 15, 25);
    frames.flush();

    const observer = FakeResizeObserver.instances[0];
    expect(observer).toBeDefined();
    if (!observer) {
      throw new Error('Expected ResizeObserver');
    }

    expect(observer.observed).toEqual([target]);
    setRect(target, 10, 70, 100, 30);
    observer.trigger();
    expect(frames.pending()).toBe(1);
    frames.flush();
    expect(highlightOf(host).style.top).toBe('70px');

    session.stop();
    expect(observer.disconnected).toBe(true);
  });

  it('scrolls the nearest scrollable ancestor that can move in the wheel direction', () => {
    const outer = document.createElement('div');
    const inner = document.createElement('div');
    const item = document.createElement('div');
    inner.append(item);
    outer.append(inner);
    document.body.append(outer);

    const outerState = makeScrollable(outer, {
      overflowY: 'auto',
      scrollHeight: 500,
      clientHeight: 200,
    });
    const innerState = makeScrollable(inner, {
      overflowY: 'auto',
      scrollHeight: 200,
      clientHeight: 100,
      scrollTop: 100,
    });

    startTrackedPicker({ doc: document, win: window, hitTest: () => [item] });
    const host = singleHost('picker');

    const bottomWheel = dispatchWheel(host, { x: 5, y: 5, deltaY: 40 });
    expect(bottomWheel.defaultPrevented).toBe(true);
    expect(innerState.scrollTop).toBe(100);
    expect(outerState.scrollTop).toBe(40);

    innerState.scrollTop = 0;
    const innerWheel = dispatchWheel(host, { x: 5, y: 5, deltaY: 40 });
    expect(innerWheel.defaultPrevented).toBe(true);
    expect(innerState.scrollTop).toBe(40);
    expect(outerState.scrollTop).toBe(40);

    innerState.scrollTop = 100;
    outerState.scrollTop = 300;
    const pageWheel = dispatchWheel(host, { x: 5, y: 5, deltaY: 40 });
    expect(pageWheel.defaultPrevented).toBe(false);
    expect(innerState.scrollTop).toBe(100);
    expect(outerState.scrollTop).toBe(300);
  });

  it('scrolls upward and horizontally when the nearest container can move', () => {
    const container = document.createElement('div');
    const item = document.createElement('div');
    container.append(item);
    document.body.append(container);

    const state = makeScrollable(container, {
      overflowX: 'auto',
      overflowY: 'auto',
      scrollHeight: 300,
      clientHeight: 100,
      scrollWidth: 300,
      clientWidth: 100,
      scrollTop: 100,
      scrollLeft: 0,
    });

    startTrackedPicker({ doc: document, win: window, hitTest: () => [item] });
    const host = singleHost('picker');

    const upWheel = dispatchWheel(host, { x: 5, y: 5, deltaY: -30 });
    expect(upWheel.defaultPrevented).toBe(true);
    expect(state.scrollTop).toBe(70);

    const rightWheel = dispatchWheel(host, { x: 5, y: 5, deltaX: 50 });
    expect(rightWheel.defaultPrevented).toBe(true);
    expect(state.scrollLeft).toBe(50);
  });

  it('handles diagonal wheel input on a vertical-only container', () => {
    const container = document.createElement('div');
    const item = document.createElement('div');
    container.append(item);
    document.body.append(container);

    const state = makeScrollable(container, {
      overflowY: 'auto',
      scrollHeight: 300,
      clientHeight: 100,
    });

    startTrackedPicker({ doc: document, win: window, hitTest: () => [item] });
    const host = singleHost('picker');

    const wheel = dispatchWheel(host, { x: 5, y: 5, deltaX: 10, deltaY: 40 });

    expect(wheel.defaultPrevented).toBe(true);
    expect(state.scrollTop).toBe(40);
    expect(state.scrollLeft).toBe(0);
  });
});

describe('startManagedPicker and result ownership', () => {
  it('a second start removes the first overlay and leaves one active session', () => {
    const { hitTest } = setupTarget();

    startManagedPicker(window, { doc: document, hitTest });
    expect(hosts('picker')).toHaveLength(1);

    startManagedPicker(window, { doc: document, hitTest });
    expect(hosts('picker')).toHaveLength(1);
    expect(window.__bugReporterPicker).toBeDefined();
  });

  it('a second start removes the result message and its timer', () => {
    const timeoutSpy = vi.spyOn(window, 'setTimeout');
    const clearSpy = vi.spyOn(window, 'clearTimeout');
    const { hitTest } = setupTarget();

    startManagedPicker(window, {
      doc: document,
      hitTest,
      resultDurationMs: 10_000,
    });
    dispatchClick(singleHost('picker'), 15, 25);
    expect(hosts('result')).toHaveLength(1);

    const timerId: unknown = timeoutSpy.mock.results[0]?.value;
    expect(timerId).toBeDefined();

    startManagedPicker(window, {
      doc: document,
      hitTest,
      resultDurationMs: 10_000,
    });

    expect(clearSpy).toHaveBeenCalledWith(timerId);
    expect(hosts('result')).toHaveLength(0);
    expect(hosts('picker')).toHaveLength(1);
  });

  it('Escape removes the result message, its timer and the active session', () => {
    const timeoutSpy = vi.spyOn(window, 'setTimeout');
    const clearSpy = vi.spyOn(window, 'clearTimeout');
    const { hitTest } = setupTarget();

    startManagedPicker(window, {
      doc: document,
      hitTest,
      resultDurationMs: 10_000,
    });
    dispatchClick(singleHost('picker'), 15, 25);
    singleHost('result');

    const timerId: unknown = timeoutSpy.mock.results[0]?.value;
    expect(timerId).toBeDefined();

    const escape = dispatchEscape(document);

    expect(escape.defaultPrevented).toBe(true);
    expect(clearSpy).toHaveBeenCalledWith(timerId);
    expect(hosts()).toHaveLength(0);
    expect(window.__bugReporterPicker).toBeUndefined();

    const pageKeyDown = vi.fn();
    document.addEventListener('keydown', pageKeyDown);
    const enterAfterEscape = new KeyboardEvent('keydown', {
      key: 'Enter',
      code: 'Enter',
      bubbles: true,
      cancelable: true,
    });
    document.body.dispatchEvent(enterAfterEscape);
    expect(enterAfterEscape.defaultPrevented).toBe(false);
    expect(pageKeyDown).toHaveBeenCalledTimes(1);

    const laterEscape = dispatchEscape(document);
    expect(laterEscape.defaultPrevented).toBe(false);
    expect(pageKeyDown).toHaveBeenCalledTimes(2);
    document.removeEventListener('keydown', pageKeyDown);
  });

  it('auto-removes the result message and clears the active session', async () => {
    const { hitTest } = setupTarget();

    startManagedPicker(window, {
      doc: document,
      hitTest,
      resultDurationMs: 20,
    });
    dispatchClick(singleHost('picker'), 15, 25);
    expect(hosts('result')).toHaveLength(1);

    await delay(80);

    expect(hosts()).toHaveLength(0);
    expect(window.__bugReporterPicker).toBeUndefined();
  });
});

describe('startPicker with onPick (screenshot capture)', () => {
  async function settle(): Promise<void> {
    for (let i = 0; i < 5; i += 1) {
      await Promise.resolve();
    }
  }

  it('calls onPick only after the overlay is removed and two frames have run', async () => {
    const { target, hitTest } = setupTarget();
    const onPick = vi.fn((picked: Element) => {
      expect(picked).toBe(target);
      expect(hosts()).toHaveLength(0);
      return Promise.resolve('Captured');
    });

    startTrackedPicker({ doc: document, win: window, hitTest, onPick });
    dispatchClick(singleHost('picker'), 15, 25);

    expect(hosts('picker')).toHaveLength(0);
    expect(onPick).not.toHaveBeenCalled();

    frames.flush();
    await settle();
    expect(onPick).not.toHaveBeenCalled();

    frames.flush();
    await settle();
    expect(onPick).toHaveBeenCalledTimes(1);

    await settle();
    expect(toastOf(singleHost('result')).textContent).toBe('Captured');
  });

  it('shows the error message onPick returns', async () => {
    const { hitTest } = setupTarget();
    const onPick = vi.fn(() => Promise.resolve('The tab was closed.'));

    startTrackedPicker({ doc: document, win: window, hitTest, onPick });
    dispatchClick(singleHost('picker'), 15, 25);
    frames.flush();
    frames.flush();
    await settle();

    expect(toastOf(singleHost('result')).textContent).toBe(
      'The tab was closed.',
    );
  });

  it('shows a fallback message when onPick rejects', async () => {
    const { hitTest } = setupTarget();
    const onPick = vi.fn(() => Promise.reject(new Error('boom')));

    startTrackedPicker({ doc: document, win: window, hitTest, onPick });
    dispatchClick(singleHost('picker'), 15, 25);
    frames.flush();
    frames.flush();
    await settle();

    expect(toastOf(singleHost('result')).textContent).toBe(
      'Could not capture the screenshot. Try again.',
    );
  });

  it('does not call onPick or show a result when stopped while waiting', async () => {
    const { hitTest } = setupTarget();
    const onPick = vi.fn(() => Promise.resolve('Captured'));
    const onEnd = vi.fn();

    const session = startTrackedPicker({
      doc: document,
      win: window,
      hitTest,
      onPick,
      onEnd,
    });
    dispatchClick(singleHost('picker'), 15, 25);
    session.stop();
    frames.flush();
    frames.flush();
    await settle();

    expect(onPick).not.toHaveBeenCalled();
    expect(onEnd).toHaveBeenCalledTimes(1);
    expect(hosts()).toHaveLength(0);
  });

  it('does not show a result when stopped while onPick is running', async () => {
    const { hitTest } = setupTarget();
    let resolvePick: (message: string) => void = () => {};
    const onPick = vi.fn(
      () =>
        new Promise<string>((resolve) => {
          resolvePick = resolve;
        }),
    );

    const session = startTrackedPicker({
      doc: document,
      win: window,
      hitTest,
      onPick,
    });
    dispatchClick(singleHost('picker'), 15, 25);
    frames.flush();
    frames.flush();
    await settle();
    expect(onPick).toHaveBeenCalledTimes(1);

    session.stop();
    resolvePick('Captured');
    await settle();

    expect(hosts()).toHaveLength(0);
  });
});
