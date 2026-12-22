import { describe, expect, it } from 'vitest';

import {
  DraftFormSchema,
  completeFields,
  emptyDraftForm,
  emptyFields,
  loadDraftForm,
  MAX_TEXT_LENGTH,
  MAX_TITLE_LENGTH,
  orderedErrors,
  prefillRepo,
  setConsoleIncluded,
  setIncluded,
  validateReport,
  type ReportFields,
} from './report-form.ts';

const ID = '123e4567-e89b-42d3-a456-426614174000';
const OTHER_ID = '223e4567-e89b-42d3-a456-426614174000';

function validFields(): ReportFields {
  return {
    repo: 'octo-org/shop',
    title: 'Save button does nothing',
    steps: '1. Open the cart\n2. Click Save',
    expected: 'The cart is saved',
    actual: 'Nothing happens',
    severity: 'high',
  };
}

describe('validateReport', () => {
  it('accepts a complete report', () => {
    expect(validateReport(validFields())).toEqual({});
  });

  it('reports every missing field with its own message', () => {
    expect(validateReport(emptyFields())).toEqual({
      repo: 'Enter the GitHub repository as owner/repository, for example octo-org/shop.',
      title: 'Enter a title.',
      steps: 'Describe the steps to reproduce the bug.',
      expected: 'Describe what you expected to happen.',
      actual: 'Describe what actually happened.',
      severity: 'Choose a severity.',
    });
  });

  it.each(['title', 'steps', 'expected', 'actual'] as const)(
    'treats whitespace-only %s as missing',
    (field) => {
      const errors = validateReport({ ...validFields(), [field]: '  \n\t ' });
      expect(Object.keys(errors)).toEqual([field]);
    },
  );

  it('accepts a title at the limit and rejects one over it', () => {
    expect(
      validateReport({ ...validFields(), title: 'a'.repeat(MAX_TITLE_LENGTH) }),
    ).toEqual({});
    expect(
      validateReport({
        ...validFields(),
        title: 'a'.repeat(MAX_TITLE_LENGTH + 1),
      }).title,
    ).toBe('Title must be 120 characters or fewer (now 121).');
  });

  it.each(['steps', 'expected', 'actual'] as const)(
    'rejects %s over 5,000 characters',
    (field) => {
      const errors = validateReport({
        ...validFields(),
        [field]: 'a'.repeat(MAX_TEXT_LENGTH + 1),
      });
      expect(errors[field]).toMatch(/5,000 characters or fewer \(now 5,001\)/);
    },
  );

  it.each([
    ['octo-org', /owner\/repository/],
    ['octo-org/shop/issues', /owner\/repository/],
    ['-octo/shop', /owner can only use/],
    ['octo-org/sh op', /repository name can only use/],
  ])('rejects the repository %j', (repo, message) => {
    const errors = validateReport({ ...validFields(), repo });
    expect(Object.keys(errors)).toEqual(['repo']);
    expect(errors.repo).toMatch(message);
  });

  it('accepts a pasted GitHub URL as the repository', () => {
    expect(
      validateReport({
        ...validFields(),
        repo: 'https://github.com/octo-org/shop.git',
      }),
    ).toEqual({});
  });

  it('measures length after trimming surrounding spaces', () => {
    expect(
      validateReport({
        ...validFields(),
        title: `  ${'a'.repeat(MAX_TITLE_LENGTH)}  `,
      }),
    ).toEqual({});
  });
});

describe('orderedErrors', () => {
  it('lists errors in form order', () => {
    expect(
      orderedErrors({ severity: 'S', title: 'T', actual: 'A' }).map(
        (error) => error.field,
      ),
    ).toEqual(['title', 'actual', 'severity']);
  });

  it('returns nothing for a valid report', () => {
    expect(orderedErrors({})).toEqual([]);
  });
});

describe('DraftFormSchema', () => {
  it('accepts a saved form, even with text still too long', () => {
    const form = {
      draftId: ID,
      fields: { ...validFields(), steps: 'a'.repeat(MAX_TEXT_LENGTH + 10) },
      excluded: ['screenshot', 'pageUrl'],
      issueOpenedAt: 1_700_000_000_000,
    };
    expect(DraftFormSchema.safeParse(form).success).toBe(true);
  });

  it.each([
    [
      'an unknown severity',
      { fields: { ...validFields(), severity: 'urgent' } },
    ],
    ['an unknown excluded key', { excluded: ['cookies'] }],
    ['a non-uuid id', { draftId: 'abc' }],
    ['an extra field', { fields: { ...validFields(), password: 'x' } }],
    [
      'a huge value',
      { fields: { ...validFields(), steps: 'a'.repeat(60_000) } },
    ],
    ['too many excluded keys', { excluded: Array(20).fill('pageUrl') }],
    ['a negative issueOpenedAt', { issueOpenedAt: -1 }],
    ['a text issueOpenedAt', { issueOpenedAt: 'yesterday' }],
    ['a negative console position', { excludedConsole: [-1] }],
    ['a console position past the buffer', { excludedConsole: [20] }],
    ['a fractional console position', { excludedConsole: [1.5] }],
    ['too many console positions', { excludedConsole: Array(21).fill(0) }],
    [
      'a huge repository',
      { fields: { ...validFields(), repo: 'a'.repeat(301) } },
    ],
  ])('rejects %s', (_label, change) => {
    const form = {
      draftId: ID,
      fields: validFields(),
      excluded: [],
      issueOpenedAt: null,
      ...change,
    };
    expect(DraftFormSchema.safeParse(form).success).toBe(false);
  });
});

describe('loadDraftForm', () => {
  it('restores a saved form for the same capture', () => {
    const saved = {
      draftId: ID,
      fields: validFields(),
      excluded: ['role'],
      issueOpenedAt: 5,
      excludedConsole: [2],
    };
    expect(loadDraftForm(saved, ID)).toEqual(saved);
  });

  it('loads a draft saved by M3, without repo or issueOpenedAt', () => {
    // The exact shape M3 wrote to storage.session.
    const m3Draft: unknown = {
      draftId: ID,
      fields: {
        title: 'Save fails',
        steps: 'Click Save',
        expected: 'Saved',
        actual: 'Nothing',
        severity: 'medium',
      },
      excluded: ['screenshot'],
    };

    expect(loadDraftForm(m3Draft, ID)).toEqual({
      draftId: ID,
      fields: {
        repo: '',
        title: 'Save fails',
        steps: 'Click Save',
        expected: 'Saved',
        actual: 'Nothing',
        severity: 'medium',
      },
      excluded: ['screenshot'],
      issueOpenedAt: null,
      excludedConsole: [],
    });
  });

  it('loads a form saved by M4, without excludedConsole', () => {
    const m4Form: unknown = {
      draftId: ID,
      fields: validFields(),
      excluded: ['role'],
      issueOpenedAt: 1_700_000_000_000,
    };
    expect(loadDraftForm(m4Form, ID)).toEqual({
      draftId: ID,
      fields: validFields(),
      excluded: ['role'],
      issueOpenedAt: 1_700_000_000_000,
      excludedConsole: [],
    });
  });

  it('removes duplicate excluded console positions', () => {
    const saved = {
      ...emptyDraftForm(ID),
      excludedConsole: [3, 1, 3],
    };
    expect(loadDraftForm(saved, ID).excludedConsole).toEqual([3, 1]);
  });

  it('still rejects an M3 draft with a broken field', () => {
    const broken: unknown = {
      draftId: ID,
      fields: { ...emptyFields(), repo: undefined, severity: 'urgent' },
      excluded: [],
    };
    expect(loadDraftForm(broken, ID)).toEqual(emptyDraftForm(ID));
  });

  it('keeps an explicit null issueOpenedAt and a saved repo', () => {
    const saved = {
      draftId: ID,
      fields: validFields(),
      excluded: [],
      issueOpenedAt: null,
    };
    expect(loadDraftForm(saved, ID).fields.repo).toBe('octo-org/shop');
  });

  it('removes duplicate excluded keys', () => {
    const saved = {
      draftId: ID,
      fields: validFields(),
      excluded: ['role', 'role', 'screenshot'],
      issueOpenedAt: null,
    };
    expect(loadDraftForm(saved, ID).excluded).toEqual(['role', 'screenshot']);
  });

  it('starts fresh when the saved form belongs to another capture', () => {
    const saved = {
      draftId: OTHER_ID,
      fields: validFields(),
      excluded: [],
      issueOpenedAt: null,
    };
    expect(loadDraftForm(saved, ID)).toEqual(emptyDraftForm(ID));
  });

  it.each([undefined, null, 'text', {}, { draftId: ID }])(
    'starts fresh for broken stored value %j',
    (raw) => {
      expect(loadDraftForm(raw, ID)).toEqual(emptyDraftForm(ID));
    },
  );
});

describe('setIncluded', () => {
  it('excludes and re-includes a key', () => {
    const excluded = setIncluded([], 'screenshot', false);
    expect(excluded).toEqual(['screenshot']);
    expect(setIncluded(excluded, 'screenshot', true)).toEqual([]);
  });

  it('never adds a key twice', () => {
    expect(setIncluded(['role'], 'role', false)).toEqual(['role']);
  });

  it('leaves other keys alone', () => {
    expect(setIncluded(['role', 'tag'], 'role', true)).toEqual(['tag']);
  });
});

describe('completeFields', () => {
  it('returns the fields with a known severity when valid', () => {
    expect(completeFields(validFields())).toEqual(validFields());
  });

  it('returns null while any field is invalid', () => {
    expect(completeFields({ ...validFields(), severity: '' })).toBeNull();
    expect(completeFields({ ...validFields(), repo: 'nope' })).toBeNull();
    expect(completeFields(emptyFields())).toBeNull();
  });
});

describe('prefillRepo', () => {
  it('fills an empty repository with the remembered one', () => {
    const form = prefillRepo(emptyDraftForm(ID), 'octo-org/shop');
    expect(form.fields.repo).toBe('octo-org/shop');
  });

  it('keeps what the tester typed, even if it is invalid', () => {
    const typed = emptyDraftForm(ID);
    typed.fields.repo = 'octo';
    expect(prefillRepo(typed, 'octo-org/shop').fields.repo).toBe('octo');
  });

  it('changes nothing when no repository is remembered', () => {
    const form = emptyDraftForm(ID);
    expect(prefillRepo(form, null)).toBe(form);
  });
});

describe('setConsoleIncluded', () => {
  it('excludes and re-includes a console error, keeping the list sorted', () => {
    const excluded = setConsoleIncluded([4], 1, false);
    expect(excluded).toEqual([1, 4]);
    expect(setConsoleIncluded(excluded, 4, true)).toEqual([1]);
  });

  it('never adds a position twice', () => {
    expect(setConsoleIncluded([2], 2, false)).toEqual([2]);
  });
});
