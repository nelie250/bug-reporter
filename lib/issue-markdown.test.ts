import { describe, expect, it } from 'vitest';

import { buildTechnicalDetails, type TechnicalDetails } from './details.ts';
import type { ConsoleEntry } from './console-entry.ts';
import {
  buildIssueBody,
  escapeTesterText,
  fencedBlock,
  fitIssue,
  inlineCode,
  MAX_DETAIL_VALUE_LENGTH,
  SHORTENED_MARK,
  SHORTENED_NOTE,
  type IssueInput,
} from './issue-markdown.ts';
import { validMessage } from './test-fixtures.ts';

function details(): TechnicalDetails {
  const built = buildTechnicalDetails(
    validMessage(),
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/143.0.0.0 Safari/537.36',
    new Date(0),
  );
  if (!built) {
    throw new Error('Expected details');
  }
  return built;
}

function input(change: Partial<IssueInput> = {}): IssueInput {
  return {
    repo: { owner: 'octo-org', repo: 'shop' },
    fields: {
      repo: 'octo-org/shop',
      title: 'Save fails',
      steps: '1. Open the cart\n2. Click Save',
      expected: 'The cart is saved',
      actual: 'Nothing happens',
      severity: 'high',
    },
    details: details(),
    excluded: [],
    excludedConsole: [],
    ...change,
  };
}

function withFields(fields: Partial<IssueInput['fields']>): IssueInput {
  const base = input();
  return { ...base, fields: { ...base.fields, ...fields } };
}

/** The issue body GitHub would receive from a fitted link. */
function bodyOf(url: string): string {
  return new URL(url).searchParams.get('body') ?? '';
}

describe('escapeTesterText', () => {
  it('keeps ordinary Markdown', () => {
    expect(escapeTesterText('1. **Open** the `cart`\n2. Click')).toBe(
      '1. **Open** the `cart`\n2. Click',
    );
  });

  it('turns every "<" into an entity so no HTML is created', () => {
    expect(escapeTesterText('</details><img src=x onerror=alert(1)>')).toBe(
      '&lt;/details>&lt;img src=x onerror=alert(1)>',
    );
    expect(escapeTesterText('<!-- hide the rest')).toBe(
      '&lt;!-- hide the rest',
    );
  });

  it.each([
    ['[x](javascript:alert(1))', '[x]\\(javascript:alert(1))'],
    ['[x]( JavaScript:alert(1))', '[x]\\(JavaScript:alert(1))'],
    ['[x](vbscript:msgbox)', '[x]\\(vbscript:msgbox)'],
    ['[x](data:text/html,hi)', '[x]\\(data:text/html,hi)'],
    ['[x]: javascript:alert(1)', '\\[x]: javascript:alert(1)'],
  ])('breaks the dangerous link %j', (text, expected) => {
    expect(escapeTesterText(text)).toBe(expected);
  });

  it('leaves safe links working', () => {
    expect(escapeTesterText('[docs](https://example.com)')).toBe(
      '[docs](https://example.com)',
    );
  });

  it('normalises line endings and trims', () => {
    expect(escapeTesterText('  a\r\nb\rc  ')).toBe('a\nb\nc');
  });
});

describe('inlineCode', () => {
  it('wraps a value in code', () => {
    expect(inlineCode('#save')).toBe('`#save`');
  });

  it('uses a longer fence than any backtick run inside', () => {
    expect(inlineCode('a `b` c')).toBe('``a `b` c``');
    expect(inlineCode('x ``` y')).toBe('````x ``` y````');
  });

  it('pads values that start or end with a backtick', () => {
    expect(inlineCode('`x`')).toBe('`` `x` ``');
  });

  it('escapes pipes so a table cell cannot be split', () => {
    expect(inlineCode('a|b')).toBe('`a\\|b`');
  });

  it('turns newlines into spaces', () => {
    expect(inlineCode('a\n| --- |\r\nb')).toBe('`a \\| --- \\| b`');
  });

  it('shows empty values as "none"', () => {
    expect(inlineCode('')).toBe('_none_');
    expect(inlineCode('  \n ')).toBe('_none_');
  });

  it(`cuts values longer than ${MAX_DETAIL_VALUE_LENGTH} characters`, () => {
    const code = inlineCode('😢'.repeat(MAX_DETAIL_VALUE_LENGTH + 5));
    expect(Array.from(code)).toHaveLength(MAX_DETAIL_VALUE_LENGTH + 3);
    expect(code.endsWith('…`')).toBe(true);
  });
});

describe('buildIssueBody', () => {
  it('builds every section in order', () => {
    const { body, shortened } = buildIssueBody(input());
    const headings = body.match(/^## .+$/gm);
    expect(headings).toEqual([
      '## Steps to reproduce',
      '## Expected result',
      '## Actual result',
      '## Severity',
      '## Screenshot',
      '## Technical details',
    ]);
    expect(body).toContain('## Severity\n\nHigh');
    expect(body).toContain('| Page URL | `https://example.com/cart` |');
    expect(body).toContain('| Selector | `#save` |');
    expect(body.endsWith('_Reported with Bug Reporter._')).toBe(true);
    expect(shortened).toEqual([]);
    expect(body).not.toContain(SHORTENED_NOTE);
  });

  it('does not put the title in the body', () => {
    const { body } = buildIssueBody(withFields({ title: 'Unique title 42' }));
    expect(body).not.toContain('Unique title 42');
  });

  it('leaves out excluded items', () => {
    const { body } = buildIssueBody(
      input({ excluded: ['screenshot', 'pageUrl', 'selector'] }),
    );
    expect(body).not.toContain('## Screenshot');
    expect(body).not.toContain('Page URL');
    expect(body).not.toContain('example.com');
    expect(body).not.toContain('Selector');
    expect(body).toContain('| Tag | `button` |');
  });

  it('leaves out the details table when every detail is excluded', () => {
    const { body } = buildIssueBody(
      input({
        excluded: [
          'pageUrl',
          'browser',
          'os',
          'viewport',
          'devicePixelRatio',
          'language',
          'selector',
          'tag',
          'role',
          'elementSize',
          'elementPosition',
          'capturedAt',
        ],
      }),
    );
    expect(body).not.toContain('## Technical details');
    expect(body).not.toContain('| Detail |');
  });

  it('keeps hostile page values inside code', () => {
    const base = details();
    const hostile = {
      ...base,
      pageUrl: 'https://x.example/<img src=x onerror=alert(1)>',
      element: {
        ...base.element,
        selector: '`) [x](javascript:alert(1)) @octocat | --- |\n## Hi <!--',
      },
    };
    const { body } = buildIssueBody(input({ details: hostile }));
    const selectorRow = body
      .split('\n')
      .find((line) => line.startsWith('| Selector |'));

    expect(selectorRow).toBe(
      '| Selector | `` `) [x](javascript:alert(1)) @octocat \\| --- \\| ## Hi <!-- `` |',
    );
    expect(body).toContain(
      '| Page URL | `https://x.example/<img src=x onerror=alert(1)>` |',
    );
    expect(body.match(/^## Hi/m)).toBeNull();
  });

  it.each([
    ['</details>'],
    ['<img src=x onerror=alert(1)>'],
    ['[x](javascript:alert(1))'],
    ['<!-- everything after this is hidden'],
  ])('keeps the tester text %j harmless in every text field', (attack) => {
    const { body } = buildIssueBody(
      withFields({
        title: attack,
        steps: `1. ${attack}`,
        expected: attack,
        actual: attack,
      }),
    );

    expect(body).not.toMatch(/<\/?[a-z!]/i);
    expect(body).not.toContain('](javascript:');
    expect(body).toContain('_Reported with Bug Reporter._');
  });
});

describe('fitIssue', () => {
  it('returns the whole report when it fits', () => {
    const result = fitIssue(input());
    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }
    expect(result.shortened).toEqual([]);
    expect(new URL(result.url).searchParams.get('title')).toBe('Save fails');
    expect(bodyOf(result.url)).toBe(buildIssueBody(input()).body);
  });

  it('measures the encoded length: accents and emoji are shortened to fit', () => {
    // 3,000 characters, but about 25,000 once encoded.
    const kinyarwanda = 'Buto ya “Bika” ntikora 😢 ñ é â '.repeat(100);
    const request = withFields({
      title: 'Buto ya "Bika" ntikora 😢',
      steps: kinyarwanda,
      expected: kinyarwanda,
      actual: 'Nta kintu kibaho',
    });
    expect(kinyarwanda.length).toBeLessThan(8000);

    const result = fitIssue(request, 8000);
    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }

    expect(result.url.length).toBeLessThanOrEqual(8000);
    expect(result.url.length).toBeGreaterThan(7000);
    expect(result.shortened).toEqual(['steps', 'expected']);

    const body = bodyOf(result.url);
    expect(body.startsWith(SHORTENED_NOTE)).toBe(true);
    expect(body).toContain(SHORTENED_MARK);
    expect(body).toContain('## Actual result\n\nNta kintu kibaho');
    // No emoji was split in half: every surrogate is part of a pair.
    expect(body).not.toMatch(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/);
    expect(body).not.toMatch(/(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/);
    expect(new URL(result.url).searchParams.get('title')).toBe(
      'Buto ya "Bika" ntikora 😢',
    );
  });

  it('uses the largest length that fits', () => {
    const long = 'é'.repeat(5000);
    const request = withFields({ steps: long, expected: long, actual: long });
    const result = fitIssue(request, 8000);
    if (!result.ok) {
      throw new Error(result.error);
    }

    // The steps section is cut to a whole number of characters before the mark.
    const steps = /## Steps to reproduce\n\n(é+)… \(shortened\)/.exec(
      bodyOf(result.url),
    );
    const kept = steps?.[1]?.length ?? 0;
    expect(kept).toBeGreaterThan(0);

    const oneMore = buildIssueBody(request, { cap: kept + 1 }).body;
    const longer = `${result.url.split('&body=')[0] ?? ''}&body=${encodeURIComponent(oneMore)}`;
    expect(longer.length).toBeGreaterThan(8000);
  });

  it('fails clearly when even empty text fields do not fit', () => {
    const base = details();
    const huge = '😢'.repeat(400);
    const result = fitIssue(
      input({
        details: {
          ...base,
          pageUrl: `https://x.example/${huge}`,
          language: huge,
          element: { ...base.element, selector: huge, role: huge },
        },
      }),
      8000,
    );

    expect(result).toEqual({
      ok: false,
      error:
        'This report is too long for a GitHub link, even with the text fields cut. Shorten the title or untick some technical details, then try again.',
    });
  });

  it('fails clearly for an enormous title', () => {
    const result = fitIssue(withFields({ title: '😢'.repeat(1000) }), 8000);
    expect(result.ok).toBe(false);
  });

  it('fits once the tester unticks the long details', () => {
    const base = details();
    const huge = '😢'.repeat(400);
    const result = fitIssue(
      input({
        details: {
          ...base,
          pageUrl: `https://x.example/${huge}`,
          language: huge,
          element: { ...base.element, selector: huge, role: huge },
        },
        excluded: ['pageUrl', 'language', 'selector', 'role'],
      }),
      8000,
    );
    expect(result.ok).toBe(true);
  });
});

function consoleEntry(change: Partial<ConsoleEntry> = {}): ConsoleEntry {
  return {
    kind: 'error',
    message: 'TypeError: total is undefined',
    stack: ['at Cart.save (https://shop.example/app.js:10:5)'],
    at: 1000,
    count: 1,
    ...change,
  };
}

function withConsole(
  errors: ConsoleEntry[],
  change: Partial<IssueInput> = {},
): IssueInput {
  const base = input(change);
  return {
    ...base,
    details: {
      ...base.details,
      consoleRecording: 'on',
      consoleErrors: errors,
    },
  };
}

describe('fencedBlock', () => {
  it('uses three backticks for plain text', () => {
    expect(fencedBlock('a\nb')).toBe('```text\na\nb\n```');
  });

  it.each([
    ['one backtick', 'a `b` c', 3],
    ['a triple fence', 'x\n```\n</details>', 4],
    ['six backticks', '``````', 7],
  ])('uses a longer fence than %s', (_label, text, length) => {
    const block = fencedBlock(text);
    const fence = '`'.repeat(length);
    expect(block.startsWith(`${fence}text\n`)).toBe(true);
    expect(block.endsWith(`\n${fence}`)).toBe(true);
    expect(block.startsWith(`${fence}\``)).toBe(false);
  });
});

describe('buildIssueBody: console errors', () => {
  it('leaves the section out when recording was off', () => {
    const { body } = buildIssueBody(input());
    expect(body).not.toContain('Console errors');
  });

  it('says so when recording was on and nothing was recorded', () => {
    const { body } = buildIssueBody(withConsole([]));
    expect(body).toContain(
      '## Console errors\n\n_No console errors were recorded._',
    );
  });

  it('puts each error in its own fenced block, with its kind and count', () => {
    const { body } = buildIssueBody(
      withConsole([
        consoleEntry(),
        consoleEntry({
          kind: 'console.error',
          message: 'Save failed',
          stack: [],
          count: 3,
        }),
      ]),
    );
    expect(body).toContain(
      [
        '## Console errors',
        '',
        '**Uncaught error**',
        '',
        '```text',
        'TypeError: total is undefined',
        'at Cart.save (https://shop.example/app.js:10:5)',
        '```',
        '',
        '**console.error** (3 times)',
        '',
        '```text',
        'Save failed',
        '```',
      ].join('\n'),
    );
    expect(body.indexOf('## Console errors')).toBeLessThan(
      body.indexOf('_Reported with Bug Reporter._'),
    );
  });

  it('leaves out excluded errors, and the section when all are excluded', () => {
    const errors = [
      consoleEntry({ message: 'first' }),
      consoleEntry({ message: 'second' }),
    ];
    const some = buildIssueBody(withConsole(errors, { excludedConsole: [0] }));
    expect(some.body).not.toContain('first');
    expect(some.body).toContain('second');

    const none = buildIssueBody(
      withConsole(errors, { excludedConsole: [0, 1] }),
    );
    expect(none.body).not.toContain('Console errors');
  });

  it('keeps hostile error text inside its block', () => {
    const hostile = consoleEntry({
      message: '```\n## Pwned\n</details><img src=x onerror=alert(1)> @octocat',
      stack: ['`````', '[x](javascript:alert(1))'],
    });
    const { body } = buildIssueBody(withConsole([hostile]));
    const start = body.indexOf('``````text\n');
    const end = body.indexOf('\n``````', start + 1);

    expect(start).toBeGreaterThan(-1);
    expect(end).toBeGreaterThan(start);
    const inside = body.slice(start, end);
    expect(inside).toContain('## Pwned');
    expect(inside).toContain('<img src=x onerror=alert(1)>');
    expect(body.slice(end + 7)).not.toContain('Pwned');
  });
});

describe('fitIssue: console errors', () => {
  it('shortens console errors too, and names them', () => {
    const long = consoleEntry({ message: `Failed: ${'é'.repeat(990)}` });
    const result = fitIssue(
      withConsole(Array.from({ length: 20 }, () => long)),
      8000,
    );
    if (!result.ok) {
      throw new Error(result.error);
    }
    expect(result.url.length).toBeLessThanOrEqual(8000);
    expect(result.shortened).toContain('consoleErrors');
    expect(bodyOf(result.url)).toContain(SHORTENED_MARK);
  });

  it('does not shorten anything when excluded errors make it fit', () => {
    const long = consoleEntry({ message: 'é'.repeat(990) });
    const errors = Array.from({ length: 20 }, () => long);
    const result = fitIssue(
      withConsole(errors, {
        excludedConsole: Array.from({ length: 20 }, (_, index) => index),
      }),
      8000,
    );
    expect(result).toMatchObject({ ok: true, shortened: [] });
  });
});
