import { describe, expect, it } from 'vitest';

import {
  formatRepo,
  getRepoForSite,
  MAX_REMEMBERED_SITES,
  newIssueUrl,
  parseRepo,
  readRepoBySite,
  RepoBySiteSchema,
  setRepoForSite,
  siteKey,
  type RepoBySite,
} from './github.ts';

describe('parseRepo', () => {
  it.each([
    ['octo-org/shop', 'octo-org', 'shop'],
    ['  octo-org/shop  ', 'octo-org', 'shop'],
    ['https://github.com/octo-org/shop', 'octo-org', 'shop'],
    ['http://www.github.com/octo-org/shop/', 'octo-org', 'shop'],
    ['github.com/octo-org/shop.git', 'octo-org', 'shop'],
    ['Octo/my_repo.v2', 'Octo', 'my_repo.v2'],
    ['a/b', 'a', 'b'],
    [`${'a'.repeat(39)}/${'r'.repeat(100)}`, 'a'.repeat(39), 'r'.repeat(100)],
  ])('reads %j', (input, owner, repo) => {
    expect(parseRepo(input)).toEqual({ ok: true, ref: { owner, repo } });
  });

  it('asks for a repository when empty', () => {
    const result = parseRepo('   ');
    expect(result.ok).toBe(false);
    expect(!result.ok && result.error).toMatch(/^Enter the GitHub repository/);
  });

  it.each([
    'octo-org',
    'octo-org/shop/issues',
    'https://github.com/octo-org',
    '/shop',
    'octo-org/',
  ])('rejects the shape %j', (input) => {
    const result = parseRepo(input);
    expect(!result.ok && result.error).toMatch(
      /^Use the form owner\/repository/,
    );
  });

  it.each(['-octo/shop', 'octo-/shop', 'oc_to/shop', `${'a'.repeat(40)}/shop`])(
    'rejects the owner in %j',
    (input) => {
      const result = parseRepo(input);
      expect(!result.ok && result.error).toMatch(/^The owner can only use/);
    },
  );

  it.each([
    'octo/sh op',
    'octo/shop?x=1',
    'octo/..',
    'octo/.',
    `octo/${'r'.repeat(101)}`,
    'octo/<script>',
  ])('rejects the repository name in %j', (input) => {
    const result = parseRepo(input);
    expect(!result.ok && result.error).toMatch(
      /^The repository name can only use/,
    );
  });

  it('formats a parsed repository back', () => {
    expect(formatRepo({ owner: 'octo-org', repo: 'shop' })).toBe(
      'octo-org/shop',
    );
  });
});

describe('siteKey', () => {
  it.each([
    ['https://shop.example/cart?id=1#top', 'https://shop.example'],
    ['http://localhost:3000/a', 'http://localhost:3000'],
    ['https://user:pw@shop.example/', 'https://shop.example'],
    ['file:///C:/site/index.html', 'file://'],
  ])('uses the origin of %j', (url, key) => {
    expect(siteKey(url)).toBe(key);
  });

  it.each(['not a url', '', 'data:text/html,hi', 'about:blank'])(
    'returns null for %j',
    (url) => {
      expect(siteKey(url)).toBeNull();
    },
  );
});

describe('repository per site', () => {
  const list: RepoBySite = [
    { site: 'https://a.example', repo: 'octo/a' },
    { site: 'https://b.example', repo: 'octo/b' },
  ];

  it('finds the repository for a site', () => {
    expect(getRepoForSite(list, 'https://b.example')).toBe('octo/b');
    expect(getRepoForSite(list, 'https://c.example')).toBeNull();
  });

  it('puts a new site first', () => {
    expect(setRepoForSite(list, 'https://c.example', 'octo/c')[0]).toEqual({
      site: 'https://c.example',
      repo: 'octo/c',
    });
  });

  it('moves an existing site to the front with its new repository', () => {
    expect(setRepoForSite(list, 'https://b.example', 'octo/new')).toEqual([
      { site: 'https://b.example', repo: 'octo/new' },
      { site: 'https://a.example', repo: 'octo/a' },
    ]);
  });

  it(`keeps only the ${MAX_REMEMBERED_SITES} most recent sites`, () => {
    const full: RepoBySite = Array.from(
      { length: MAX_REMEMBERED_SITES },
      (_, index) => ({ site: `https://s${index}.example`, repo: 'octo/r' }),
    );
    const next = setRepoForSite(full, 'https://new.example', 'octo/n');
    expect(next).toHaveLength(MAX_REMEMBERED_SITES);
    expect(next[0]?.site).toBe('https://new.example');
    expect(next.some((entry) => entry.site === 'https://s99.example')).toBe(
      false,
    );
    expect(RepoBySiteSchema.safeParse(next).success).toBe(true);
  });

  it('reads a valid stored list', () => {
    expect(readRepoBySite(list)).toEqual(list);
  });

  it.each([
    ['nothing', undefined],
    ['an object', { 'https://a.example': 'octo/a' }],
    ['an extra key', [{ site: 'https://a.example', repo: 'o/a', token: 'x' }]],
    ['an empty site', [{ site: '', repo: 'octo/a' }]],
    [
      'too many sites',
      Array.from({ length: MAX_REMEMBERED_SITES + 1 }, () => ({
        site: 'https://a.example',
        repo: 'octo/a',
      })),
    ],
  ])('treats %s as an empty list', (_label, raw) => {
    expect(readRepoBySite(raw)).toEqual([]);
  });
});

describe('newIssueUrl', () => {
  it('encodes the title and body', () => {
    expect(
      newIssueUrl({ owner: 'octo', repo: 'shop' }, 'A & B', 'x=1\n#2'),
    ).toBe(
      'https://github.com/octo/shop/issues/new?title=A%20%26%20B&body=x%3D1%0A%232',
    );
  });

  it('encodes accents and emoji as UTF-8', () => {
    const url = newIssueUrl({ owner: 'o', repo: 'r' }, 'Bùto 😢', '');
    expect(url).toContain('title=B%C3%B9to%20%F0%9F%98%A2');
  });

  it('cannot be redirected by a crafted title', () => {
    const url = new URL(
      newIssueUrl({ owner: 'o', repo: 'r' }, '&body=evil', 'real'),
    );
    expect(url.searchParams.get('title')).toBe('&body=evil');
    expect(url.searchParams.get('body')).toBe('real');
    expect(url.host).toBe('github.com');
  });
});
