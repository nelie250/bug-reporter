import { beforeEach, describe, expect, it } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';

describe('fake browser', () => {
  beforeEach(() => {
    fakeBrowser.reset();
  });

  it('writes and reads a storage value', async () => {
    await fakeBrowser.storage.local.set({ smokeTest: 'ok' });

    const stored = await fakeBrowser.storage.local.get('smokeTest');

    expect(stored).toEqual({ smokeTest: 'ok' });
  });
});
