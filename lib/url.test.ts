import { describe, expect, it } from 'vitest';

import { isSamePage, stripQueryAndHash } from './url.ts';

describe('stripQueryAndHash', () => {
  it('removes the query string and hash but keeps the path', () => {
    expect(
      stripQueryAndHash('https://example.com/orders/42?token=secret#details'),
    ).toBe('https://example.com/orders/42');
  });

  it('keeps a URL without a query string or hash unchanged', () => {
    expect(stripQueryAndHash('https://example.com/')).toBe(
      'https://example.com/',
    );
  });

  it('returns null for an invalid URL', () => {
    expect(stripQueryAndHash('not a url')).toBeNull();
  });

  it('returns null for a relative URL', () => {
    expect(stripQueryAndHash('/orders/42?token=secret')).toBeNull();
  });
});

describe('isSamePage', () => {
  it('treats URLs that differ only in the hash as the same page', () => {
    expect(
      isSamePage('https://a.test/x?y=1#one', 'https://a.test/x?y=1#two'),
    ).toBe(true);
  });

  it('treats a different path, query or origin as a different page', () => {
    expect(isSamePage('https://a.test/x', 'https://a.test/y')).toBe(false);
    expect(isSamePage('https://a.test/x?y=1', 'https://a.test/x?y=2')).toBe(
      false,
    );
    expect(isSamePage('https://a.test/x', 'https://b.test/x')).toBe(false);
  });

  it('returns false for invalid URLs', () => {
    expect(isSamePage('nope', 'https://a.test/')).toBe(false);
    expect(isSamePage('https://a.test/', '')).toBe(false);
  });
});
