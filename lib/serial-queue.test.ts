import { describe, expect, it } from 'vitest';

import { createSerialQueue } from './serial-queue.ts';

function deferred() {
  let resolve: () => void = () => undefined;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

describe('createSerialQueue', () => {
  it('runs one task at a time, in order', async () => {
    const run = createSerialQueue();
    const log: string[] = [];
    const gate = deferred();

    const first = run(async () => {
      log.push('first:start');
      await gate.promise;
      log.push('first:end');
    });
    const second = run(() => {
      log.push('second');
      return Promise.resolve();
    });

    await Promise.resolve();
    expect(log).toEqual(['first:start']);
    gate.resolve();
    await Promise.all([first, second]);
    expect(log).toEqual(['first:start', 'first:end', 'second']);
  });

  it('passes results back', async () => {
    const run = createSerialQueue();
    await expect(run(() => Promise.resolve(42))).resolves.toBe(42);
  });

  it('keeps going after a task fails', async () => {
    const run = createSerialQueue();
    const failed = run(() => Promise.reject(new Error('boom')));
    const next = run(() => Promise.resolve('ok'));
    await expect(failed).rejects.toThrow('boom');
    await expect(next).resolves.toBe('ok');
  });
});
