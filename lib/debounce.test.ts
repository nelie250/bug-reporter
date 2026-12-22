import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createDebouncer } from './debounce.ts';

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('createDebouncer', () => {
  it('runs once after the wait, even when scheduled many times', () => {
    const callback = vi.fn();
    const debouncer = createDebouncer(callback, 400);

    debouncer.schedule();
    vi.advanceTimersByTime(300);
    debouncer.schedule();
    vi.advanceTimersByTime(300);
    expect(callback).not.toHaveBeenCalled();

    vi.advanceTimersByTime(100);
    expect(callback).toHaveBeenCalledTimes(1);
    expect(debouncer.pending()).toBe(false);
  });

  it('flush runs a pending callback immediately, once', () => {
    const callback = vi.fn();
    const debouncer = createDebouncer(callback, 400);

    debouncer.schedule();
    debouncer.flush();
    expect(callback).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(1000);
    expect(callback).toHaveBeenCalledTimes(1);
  });

  it('flush does nothing when nothing is pending', () => {
    const callback = vi.fn();
    const debouncer = createDebouncer(callback, 400);

    debouncer.flush();
    expect(callback).not.toHaveBeenCalled();
  });

  it('cancel drops a pending callback', () => {
    const callback = vi.fn();
    const debouncer = createDebouncer(callback, 400);

    debouncer.schedule();
    expect(debouncer.pending()).toBe(true);
    debouncer.cancel();
    vi.advanceTimersByTime(1000);

    expect(callback).not.toHaveBeenCalled();
    expect(debouncer.pending()).toBe(false);
  });
});
