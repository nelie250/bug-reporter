import { buildUniqueSelector } from './selector.ts';

export type HitTest = (x: number, y: number) => Element[];

export interface PickerOptions {
  doc?: Document;
  win?: Window;
  hitTest?: HitTest;
  resultDurationMs?: number;
  onEnd?: () => void;
  /**
   * Called with the picked element after the overlay has been removed and two
   * frames have been painted, so the page can be measured and captured without
   * the overlay. Resolves to the message shown to the tester. Without it, the
   * picker shows the element's selector.
   */
  onPick?: (target: Element) => Promise<string>;
}

export interface PickerSession {
  stop(): void;
}

declare global {
  interface Window {
    __bugReporterPicker?: PickerSession;
  }
}

export function startManagedPicker(
  win: Window,
  options: PickerOptions = {},
): void {
  win.__bugReporterPicker?.stop();

  let ended = false;
  let session: PickerSession | null = null;

  const slot: PickerSession = {
    stop() {
      if (ended) {
        return;
      }

      ended = true;
      session?.stop();

      if (win.__bugReporterPicker === slot) {
        win.__bugReporterPicker = undefined;
      }
    },
  };

  win.__bugReporterPicker = slot;

  try {
    session = startPicker({
      ...options,
      win,
      doc: options.doc ?? win.document,
      onEnd: () => {
        if (!ended) {
          ended = true;

          if (win.__bugReporterPicker === slot) {
            win.__bugReporterPicker = undefined;
          }
        }

        options.onEnd?.();
      },
    });
  } catch (error) {
    ended = true;

    if (win.__bugReporterPicker === slot) {
      win.__bugReporterPicker = undefined;
    }

    throw error;
  }
}

const DISABLED_CONTROL_SELECTOR = ':disabled, [aria-disabled="true"]';
const RESULT_DURATION_MS = 4000;
const PICK_FAILED_MESSAGE = 'Could not capture the screenshot. Try again.';

function isActivationKey(event: KeyboardEvent): boolean {
  return event.key === 'Enter' || event.key === ' ' || event.code === 'Space';
}

const PICKER_CSS = `
  .highlight {
    position: fixed;
    display: none;
    box-sizing: border-box;
    border: 2px solid #2563eb;
    background: rgba(37, 99, 235, 0.12);
    pointer-events: none;
    z-index: 2147483647;
  }
`;

const RESULT_CSS = `
  .toast {
    max-width: min(420px, calc(100vw - 32px));
    padding: 10px 12px;
    border-radius: 6px;
    background: #111827;
    color: #ffffff;
    font: 13px/1.4 system-ui, sans-serif;
    overflow-wrap: anywhere;
    box-shadow: 0 4px 16px rgba(0, 0, 0, 0.25);
  }
`;

export function findPickerTarget(
  doc: Document,
  hitTest: HitTest,
  x: number,
  y: number,
  overlayHost: Element | null = null,
): Element | null {
  const hit = findHitElement(hitTest, x, y, overlayHost);
  if (!hit) {
    return null;
  }

  return findDisabledControlAtPoint(doc, hit, x, y) ?? hit;
}

export function startPicker(options: PickerOptions = {}): PickerSession {
  const doc = options.doc ?? document;
  const win = options.win ?? doc.defaultView;

  if (!win) {
    throw new Error('Picker requires a window');
  }

  const hitTest: HitTest =
    options.hitTest ?? ((x, y) => Array.from(doc.elementsFromPoint(x, y)));
  const resultDurationMs = options.resultDurationMs ?? RESULT_DURATION_MS;

  let phase: 'picking' | 'capturing' | 'result' | 'ended' = 'picking';
  let pickerAbort: AbortController | null = new AbortController();
  let resultAbort: AbortController | null = null;
  let overlayHost: HTMLDivElement | null = null;
  let resultHost: HTMLDivElement | null = null;
  let highlight: HTMLDivElement | null = null;
  let hovered: Element | null = null;
  let lastPointer: { x: number; y: number } | null = null;
  let pendingFrame: number | null = null;
  let resultTimer: number | null = null;
  let resizeObserver: ResizeObserver | null = null;
  let onEndCalled = false;

  const stopEvent = (event: Event): void => {
    event.stopPropagation();
    event.stopImmediatePropagation();
  };

  const blockEvent = (event: Event): void => {
    event.preventDefault();
    stopEvent(event);
  };

  const hasRaf = typeof win.requestAnimationFrame === 'function';

  const scheduleFrame = (callback: () => void): number => {
    if (hasRaf) {
      return win.requestAnimationFrame(() => callback());
    }

    return win.setTimeout(callback, 16);
  };

  const cancelFrame = (handle: number): void => {
    if (hasRaf) {
      win.cancelAnimationFrame(handle);
    } else {
      win.clearTimeout(handle);
    }
  };

  const waitFrames = (count: number): Promise<void> =>
    new Promise((resolve) => {
      const step = (remaining: number): void => {
        if (remaining <= 0) {
          resolve();
          return;
        }
        scheduleFrame(() => step(remaining - 1));
      };
      step(count);
    });

  const capturePick = async (
    target: Element,
    onPick: (target: Element) => Promise<string>,
  ): Promise<void> => {
    phase = 'capturing';

    let message: string;
    try {
      // Two frames: the first runs before the overlay removal is painted,
      // the second runs after it is on screen.
      await waitFrames(2);
      if (phase !== 'capturing') {
        return;
      }
      message = await onPick(target);
    } catch {
      message = PICK_FAILED_MESSAGE;
    }

    if (phase === 'capturing') {
      showResult(message);
    }
  };

  const scheduleUpdate = (): void => {
    if (phase !== 'picking' || pendingFrame !== null) {
      return;
    }

    pendingFrame = scheduleFrame(() => {
      pendingFrame = null;

      if (phase !== 'picking' || !lastPointer) {
        return;
      }

      const target = findPickerTarget(
        doc,
        hitTest,
        lastPointer.x,
        lastPointer.y,
        overlayHost,
      );

      setHovered(target);
    });
  };

  const positionHighlight = (): void => {
    if (!highlight) {
      return;
    }

    if (!hovered || !hovered.isConnected) {
      highlight.style.display = 'none';
      return;
    }

    const rect = hovered.getBoundingClientRect();
    const inViewport =
      rect.width > 0 &&
      rect.height > 0 &&
      rect.right >= 0 &&
      rect.bottom >= 0 &&
      rect.left <= win.innerWidth &&
      rect.top <= win.innerHeight;

    if (!inViewport) {
      highlight.style.display = 'none';
      return;
    }

    highlight.style.display = 'block';
    highlight.style.left = `${rect.left}px`;
    highlight.style.top = `${rect.top}px`;
    highlight.style.width = `${rect.width}px`;
    highlight.style.height = `${rect.height}px`;
  };

  const setHovered = (target: Element | null): void => {
    if (target !== hovered) {
      if (hovered) {
        resizeObserver?.unobserve(hovered);
      }

      hovered = target;

      if (hovered) {
        resizeObserver?.observe(hovered);
      }
    }

    positionHighlight();
  };

  const stopPickerPhase = (): void => {
    pickerAbort?.abort();
    pickerAbort = null;

    if (pendingFrame !== null) {
      cancelFrame(pendingFrame);
      pendingFrame = null;
    }

    resizeObserver?.disconnect();
    resizeObserver = null;
    overlayHost?.remove();
    overlayHost = null;
    highlight = null;
    hovered = null;
    lastPointer = null;
  };

  const finish = (): void => {
    if (phase === 'ended') {
      return;
    }

    phase = 'ended';
    stopPickerPhase();

    resultAbort?.abort();
    resultAbort = null;

    if (resultTimer !== null) {
      win.clearTimeout(resultTimer);
      resultTimer = null;
    }

    resultHost?.remove();
    resultHost = null;

    if (!onEndCalled) {
      onEndCalled = true;
      options.onEnd?.();
    }
  };

  const showResult = (message: string): void => {
    phase = 'result';

    const host = doc.createElement('div');
    host.setAttribute('data-bug-reporter', 'result');
    applyResultHostStyles(host);

    const shadow = host.attachShadow({ mode: 'open' });
    const style = doc.createElement('style');
    style.textContent = RESULT_CSS;
    const toast = doc.createElement('div');
    toast.className = 'toast';
    toast.textContent = message;
    shadow.append(style, toast);
    doc.documentElement.append(host);
    resultHost = host;

    const abort = new AbortController();
    resultAbort = abort;
    win.addEventListener(
      'keydown',
      (event) => {
        if (event.key !== 'Escape') {
          return;
        }

        blockEvent(event);
        finish();
      },
      { capture: true, signal: abort.signal },
    );

    resultTimer = win.setTimeout(() => {
      resultTimer = null;
      finish();
    }, resultDurationMs);
  };

  const host = doc.createElement('div');
  host.setAttribute('data-bug-reporter', 'picker');
  applyPickerHostStyles(host);

  const shadow = host.attachShadow({ mode: 'open' });
  const style = doc.createElement('style');
  style.textContent = PICKER_CSS;
  highlight = doc.createElement('div');
  highlight.className = 'highlight';
  highlight.style.display = 'none';
  shadow.append(style, highlight);
  overlayHost = host;
  doc.documentElement.append(host);

  if (typeof ResizeObserver !== 'undefined') {
    resizeObserver = new ResizeObserver(() => {
      scheduleUpdate();
    });
  }

  const signal = pickerAbort.signal;

  win.addEventListener(
    'keydown',
    (event) => {
      if (event.key === 'Escape') {
        blockEvent(event);
        finish();
        return;
      }

      if (isActivationKey(event)) {
        blockEvent(event);
      }
    },
    { capture: true, signal },
  );

  win.addEventListener(
    'keyup',
    (event) => {
      if (isActivationKey(event)) {
        blockEvent(event);
      }
    },
    { capture: true, signal },
  );

  win.addEventListener(
    'keypress',
    (event) => {
      if (isActivationKey(event)) {
        blockEvent(event);
      }
    },
    { capture: true, signal },
  );

  win.addEventListener('resize', scheduleUpdate, { signal });
  doc.addEventListener('scroll', scheduleUpdate, {
    capture: true,
    passive: true,
    signal,
  });

  win.addEventListener(
    'pointermove',
    (event) => {
      stopEvent(event);
      lastPointer = { x: event.clientX, y: event.clientY };
      scheduleUpdate();
    },
    { capture: true, signal },
  );

  win.addEventListener('pointerdown', blockEvent, { capture: true, signal });
  win.addEventListener('mousedown', blockEvent, { capture: true, signal });
  win.addEventListener('pointerup', stopEvent, { capture: true, signal });
  win.addEventListener('mouseup', stopEvent, { capture: true, signal });
  win.addEventListener('auxclick', blockEvent, { capture: true, signal });
  win.addEventListener('contextmenu', blockEvent, { capture: true, signal });

  win.addEventListener(
    'click',
    (event) => {
      blockEvent(event);

      if (event.button !== 0) {
        return;
      }

      lastPointer = { x: event.clientX, y: event.clientY };
      const target = findPickerTarget(
        doc,
        hitTest,
        event.clientX,
        event.clientY,
        host,
      );
      if (!target) {
        return;
      }

      if (options.onPick) {
        stopPickerPhase();
        void capturePick(target, options.onPick);
        return;
      }

      const selector = buildUniqueSelector(target);
      stopPickerPhase();
      showResult(
        selector
          ? `Selected: ${selector}`
          : 'Unable to create a selector for this element.',
      );
    },
    { capture: true, signal },
  );

  win.addEventListener(
    'wheel',
    (event) => {
      const hit = findHitElement(hitTest, event.clientX, event.clientY, host);
      if (!hit) {
        return;
      }

      const scrollable = findScrollableAncestor(
        doc,
        win,
        hit,
        event.deltaX,
        event.deltaY,
      );

      if (!scrollable) {
        return;
      }

      blockEvent(event);

      const style = win.getComputedStyle(scrollable);
      if (allowsScrollOverflow(style.overflowX)) {
        scrollable.scrollLeft += event.deltaX;
      }
      if (allowsScrollOverflow(style.overflowY)) {
        scrollable.scrollTop += event.deltaY;
      }

      scheduleUpdate();
    },
    { capture: true, passive: false, signal },
  );

  return { stop: finish };
}

function findHitElement(
  hitTest: HitTest,
  x: number,
  y: number,
  overlayHost: Element | null,
): Element | null {
  const elements = hitTest(x, y);

  for (const element of elements) {
    if (!isOverlayElement(element, overlayHost)) {
      return element;
    }
  }

  return null;
}

function isOverlayElement(
  element: Element,
  overlayHost: Element | null,
): boolean {
  if (!overlayHost) {
    return false;
  }

  if (element === overlayHost || overlayHost.contains(element)) {
    return true;
  }

  const shadow = overlayHost.shadowRoot;
  return shadow !== null && shadow.contains(element);
}

function findDisabledControlAtPoint(
  doc: Document,
  container: Element,
  x: number,
  y: number,
): Element | null {
  const candidates: Element[] = [];

  if (container.matches(DISABLED_CONTROL_SELECTOR)) {
    candidates.push(container);
  }

  candidates.push(
    ...Array.from(container.querySelectorAll(DISABLED_CONTROL_SELECTOR)),
  );

  let best: Element | null = null;
  let bestDepth = -1;

  for (const candidate of candidates) {
    const rect = candidate.getBoundingClientRect();

    if (
      rect.width <= 0 ||
      rect.height <= 0 ||
      x < rect.left ||
      x > rect.right ||
      y < rect.top ||
      y > rect.bottom
    ) {
      continue;
    }

    const view = doc.defaultView;
    if (!view) {
      continue;
    }

    const style = view.getComputedStyle(candidate);
    if (
      style.pointerEvents !== 'none' ||
      style.display === 'none' ||
      style.visibility === 'hidden' ||
      style.visibility === 'collapse'
    ) {
      continue;
    }

    const depth = elementDepth(candidate);
    if (depth > bestDepth) {
      best = candidate;
      bestDepth = depth;
    }
  }

  return best;
}

function elementDepth(element: Element): number {
  let depth = 0;
  let current = element.parentElement;

  while (current) {
    depth += 1;
    current = current.parentElement;
  }

  return depth;
}

function findScrollableAncestor(
  doc: Document,
  win: Window,
  element: Element,
  deltaX: number,
  deltaY: number,
): Element | null {
  if (deltaX === 0 && deltaY === 0) {
    return null;
  }

  let current: Element | null = element;

  while (current && current !== doc.body && current !== doc.documentElement) {
    const style = win.getComputedStyle(current);

    if (canScrollInDirection(current, style, deltaX, deltaY)) {
      return current;
    }

    current = current.parentElement;
  }

  return null;
}

function allowsScrollOverflow(value: string): boolean {
  return value === 'auto' || value === 'scroll' || value === 'overlay';
}

function canScrollInDirection(
  element: Element,
  style: CSSStyleDeclaration,
  deltaX: number,
  deltaY: number,
): boolean {
  const movesY =
    deltaY !== 0 &&
    allowsScrollOverflow(style.overflowY) &&
    element.scrollHeight > element.clientHeight &&
    (deltaY > 0
      ? element.scrollTop + element.clientHeight < element.scrollHeight - 0.5
      : element.scrollTop > 0.5);

  const movesX =
    deltaX !== 0 &&
    allowsScrollOverflow(style.overflowX) &&
    element.scrollWidth > element.clientWidth &&
    (deltaX > 0
      ? element.scrollLeft + element.clientWidth < element.scrollWidth - 0.5
      : element.scrollLeft > 0.5);

  return movesX || movesY;
}

function applyPickerHostStyles(host: HTMLDivElement): void {
  const styles: Record<string, string> = {
    position: 'fixed',
    inset: '0',
    width: '100vw',
    height: '100vh',
    margin: '0',
    padding: '0',
    border: '0',
    background: 'transparent',
    display: 'block',
    visibility: 'visible',
    opacity: '1',
    transform: 'none',
    filter: 'none',
    'z-index': '2147483647',
    'pointer-events': 'auto',
    cursor: 'crosshair',
    'box-sizing': 'border-box',
    overflow: 'hidden',
  };

  for (const [property, value] of Object.entries(styles)) {
    host.style.setProperty(property, value, 'important');
  }
}

function applyResultHostStyles(host: HTMLDivElement): void {
  const styles: Record<string, string> = {
    position: 'fixed',
    right: '16px',
    bottom: '16px',
    left: 'auto',
    top: 'auto',
    width: 'auto',
    height: 'auto',
    margin: '0',
    padding: '0',
    border: '0',
    background: 'transparent',
    display: 'block',
    visibility: 'visible',
    opacity: '1',
    transform: 'none',
    filter: 'none',
    'z-index': '2147483647',
    'pointer-events': 'none',
    'box-sizing': 'border-box',
  };

  for (const [property, value] of Object.entries(styles)) {
    host.style.setProperty(property, value, 'important');
  }
}
