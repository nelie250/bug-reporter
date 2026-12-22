import { describe, expect, it } from 'vitest';

import {
  DraftFormSchema,
  emptyDraftForm,
  emptyFields,
  loadDraftForm,
  MAX_TEXT_LENGTH,
  MAX_TITLE_LENGTH,
  orderedErrors,
  setIncluded,
  validateReport,
  type ReportFields,
} from './report-form.ts';

const ID = '123e4567-e89b-42d3-a456-426614174000';
const OTHER_ID = '223e4567-e89b-42d3-a456-426614174000';

function validFields(): ReportFields {
  return {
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
  ])('rejects %s', (_label, change) => {
    const form = {
      draftId: ID,
      fields: validFields(),
      excluded: [],
      ...change,
    };
    expect(DraftFormSchema.safeParse(form).success).toBe(false);
  });
});

describe('loadDraftForm', () => {
  it('restores a saved form for the same capture', () => {
    const saved = { draftId: ID, fields: validFields(), excluded: ['role'] };
    expect(loadDraftForm(saved, ID)).toEqual(saved);
  });

  it('removes duplicate excluded keys', () => {
    const saved = {
      draftId: ID,
      fields: validFields(),
      excluded: ['role', 'role', 'screenshot'],
    };
    expect(loadDraftForm(saved, ID).excluded).toEqual(['role', 'screenshot']);
  });

  it('starts fresh when the saved form belongs to another capture', () => {
    const saved = { draftId: OTHER_ID, fields: validFields(), excluded: [] };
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
