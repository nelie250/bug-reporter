import { describe, expect, it } from 'vitest';

import { readZipEntries } from './zip.ts';

interface FakeEntry {
  name: string;
  /** Bytes as stored in the archive. */
  data: Uint8Array;
  /** Size after decompression. */
  size?: number;
  method?: number;
  flags?: number;
}

const text = (value: string): Uint8Array => new TextEncoder().encode(value);

/** Writes a minimal zip: local headers, central directory, end record. */
function makeZip(entries: FakeEntry[], comment = ''): Uint8Array {
  const parts: number[] = [];
  const central: number[] = [];
  const push16 = (target: number[], value: number) => {
    target.push(value & 0xff, (value >>> 8) & 0xff);
  };
  const push32 = (target: number[], value: number) => {
    push16(target, value & 0xffff);
    push16(target, (value >>> 16) & 0xffff);
  };

  for (const entry of entries) {
    const name = text(entry.name);
    const offset = parts.length;
    const method = entry.method ?? 0;
    const size = entry.size ?? entry.data.length;
    push32(parts, 0x04034b50);
    push16(parts, 20);
    push16(parts, entry.flags ?? 0);
    push16(parts, method);
    push32(parts, 0);
    push32(parts, 0);
    push32(parts, entry.data.length);
    push32(parts, size);
    push16(parts, name.length);
    push16(parts, 0);
    parts.push(...name, ...entry.data);

    push32(central, 0x02014b50);
    push16(central, 20);
    push16(central, 20);
    push16(central, entry.flags ?? 0);
    push16(central, method);
    push32(central, 0);
    push32(central, 0);
    push32(central, entry.data.length);
    push32(central, size);
    push16(central, name.length);
    push16(central, 0);
    push16(central, 0);
    push16(central, 0);
    push16(central, 0);
    push32(central, 0);
    push32(central, offset);
    central.push(...name);
  }

  const directoryOffset = parts.length;
  const end: number[] = [];
  push32(end, 0x06054b50);
  push16(end, 0);
  push16(end, 0);
  push16(end, entries.length);
  push16(end, entries.length);
  push32(end, central.length);
  push32(end, directoryOffset);
  const commentBytes = text(comment);
  push16(end, commentBytes.length);
  return new Uint8Array([...parts, ...central, ...end, ...commentBytes]);
}

const noInflate = (): Uint8Array => {
  throw new Error('inflate should not be called');
};

describe('readZipEntries', () => {
  it('reads stored files by name', () => {
    const zip = makeZip([
      { name: 'manifest.json', data: text('{"name":"x"}') },
      { name: 'icon/16.png', data: new Uint8Array([1, 2, 3]) },
    ]);
    const entries = readZipEntries(zip, noInflate);
    expect([...entries.keys()]).toEqual(['manifest.json', 'icon/16.png']);
    expect(new TextDecoder().decode(entries.get('manifest.json'))).toBe(
      '{"name":"x"}',
    );
  });

  it('inflates deflated files with the given function', () => {
    const zip = makeZip([
      { name: 'a.txt', data: new Uint8Array([9]), size: 5, method: 8 },
    ]);
    const entries = readZipEntries(zip, (data) => {
      expect([...data]).toEqual([9]);
      return text('hello');
    });
    expect(new TextDecoder().decode(entries.get('a.txt'))).toBe('hello');
  });

  it('finds the end record behind a comment', () => {
    const zip = makeZip([{ name: 'a', data: text('x') }], 'built by wxt');
    expect(readZipEntries(zip, noInflate).has('a')).toBe(true);
  });

  it('reads an empty archive', () => {
    expect(readZipEntries(makeZip([]), noInflate).size).toBe(0);
  });

  it.each([
    ['an empty file', new Uint8Array()],
    ['text', text('not a zip at all, just some words here')],
  ])('rejects %s', (_name, bytes) => {
    expect(() => readZipEntries(bytes, noInflate)).toThrow();
  });

  it('rejects a truncated archive', () => {
    const zip = makeZip([{ name: 'manifest.json', data: text('{}') }]);
    // Keep the end record but point the directory past the end.
    const broken = zip.slice();
    new DataView(broken.buffer).setUint32(broken.length - 6, 10_000, true);
    expect(() => readZipEntries(broken, noInflate)).toThrow(/truncated/);
  });

  it('rejects an unsupported compression method', () => {
    const zip = makeZip([{ name: 'a', data: text('x'), method: 12 }]);
    expect(() => readZipEntries(zip, noInflate)).toThrow(/unsupported/);
  });

  it('rejects an encrypted file', () => {
    const zip = makeZip([{ name: 'a', data: text('x'), flags: 1 }]);
    expect(() => readZipEntries(zip, noInflate)).toThrow(/encrypted/);
  });

  it('rejects a file whose size does not match', () => {
    const zip = makeZip([{ name: 'a', data: text('x'), size: 7 }]);
    expect(() => readZipEntries(zip, noInflate)).toThrow(/wrong size/);
  });
});
