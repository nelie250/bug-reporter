import { describe, expect, it } from 'vitest';

import { stripQueryAndHash } from './url.ts';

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
