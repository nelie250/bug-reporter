export interface Debouncer {
  /** Runs the callback after `ms` of quiet, restarting the wait each call. */
  schedule(): void;
  /** Runs a pending callback now. Does nothing when nothing is pending. */
  flush(): void;
  /** Drops a pending callback without running it. */
  cancel(): void;
  /** True while a callback is waiting to run. */
  pending(): boolean;
}

export function createDebouncer(callback: () => void, ms: number): Debouncer {
  let timer: ReturnType<typeof setTimeout> | null = null;

  const clear = (): void => {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
  };

  return {
    schedule() {
      clear();
      timer = setTimeout(() => {
        timer = null;
        callback();
      }, ms);
    },
    flush() {
      if (timer === null) {
        return;
      }
      clear();
      callback();
    },
    cancel: clear,
    pending: () => timer !== null,
  };
}
