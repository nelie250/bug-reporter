import { z } from 'zod/mini';

import { EXCLUDABLE_KEYS, type ExcludableKey } from './detail-rows.ts';
import { DraftIdSchema } from './draft.ts';

export const SEVERITIES = ['critical', 'high', 'medium', 'low'] as const;

const SeveritySchema = z.enum(SEVERITIES);

export type Severity = (typeof SEVERITIES)[number];

export const SEVERITY_LABELS: Record<Severity, string> = {
  critical: 'Critical',
  high: 'High',
  medium: 'Medium',
  low: 'Low',
};

export const MAX_TITLE_LENGTH = 120;
export const MAX_TEXT_LENGTH = 5000;

/**
 * Stored drafts may hold text that is still too long (the tester is typing),
 * so storage allows more than validation does. This cap only stops a broken
 * or hostile value from filling session storage.
 */
const MAX_STORED_LENGTH = 50_000;

const storedText = z.string().check(z.maxLength(MAX_STORED_LENGTH));

export const ReportFieldsSchema = z.strictObject({
  title: storedText,
  steps: storedText,
  expected: storedText,
  actual: storedText,
  severity: z.union([SeveritySchema, z.literal('')]),
});

export type ReportFields = z.infer<typeof ReportFieldsSchema>;

export type FieldName = keyof ReportFields;

/** Order used for the form and for the error summary. */
export const FIELD_ORDER: readonly FieldName[] = [
  'title',
  'steps',
  'expected',
  'actual',
  'severity',
];

export const FIELD_LABELS: Record<FieldName, string> = {
  title: 'Title',
  steps: 'Steps to reproduce',
  expected: 'Expected result',
  actual: 'Actual result',
  severity: 'Severity',
};

export const DraftFormSchema = z.strictObject({
  draftId: DraftIdSchema,
  fields: ReportFieldsSchema,
  excluded: z
    .array(z.enum(EXCLUDABLE_KEYS))
    .check(z.maxLength(EXCLUDABLE_KEYS.length)),
});

export type DraftForm = z.infer<typeof DraftFormSchema>;

export function emptyFields(): ReportFields {
  return { title: '', steps: '', expected: '', actual: '', severity: '' };
}

export function emptyDraftForm(draftId: string): DraftForm {
  return { draftId, fields: emptyFields(), excluded: [] };
}

/**
 * Returns the saved form for this capture, or a fresh one when nothing valid
 * is stored or the saved form belongs to another capture.
 */
export function loadDraftForm(raw: unknown, draftId: string): DraftForm {
  const parsed = DraftFormSchema.safeParse(raw);
  if (!parsed.success || parsed.data.draftId !== draftId) {
    return emptyDraftForm(draftId);
  }

  return { ...parsed.data, excluded: unique(parsed.data.excluded) };
}

export type FieldErrors = Partial<Record<FieldName, string>>;

const MISSING: Record<FieldName, string> = {
  title: 'Enter a title.',
  steps: 'Describe the steps to reproduce the bug.',
  expected: 'Describe what you expected to happen.',
  actual: 'Describe what actually happened.',
  severity: 'Choose a severity.',
};

const TEXT_LIMITS: Record<Exclude<FieldName, 'severity'>, number> = {
  title: MAX_TITLE_LENGTH,
  steps: MAX_TEXT_LENGTH,
  expected: MAX_TEXT_LENGTH,
  actual: MAX_TEXT_LENGTH,
};

/**
 * Checks the fields the tester filled in. Returns one message per invalid
 * field; an empty object means the report is valid. Whitespace alone counts
 * as empty.
 */
export function validateReport(fields: ReportFields): FieldErrors {
  const errors: FieldErrors = {};

  for (const name of ['title', 'steps', 'expected', 'actual'] as const) {
    const value = fields[name].trim();
    const limit = TEXT_LIMITS[name];

    if (value === '') {
      errors[name] = MISSING[name];
    } else if (value.length > limit) {
      errors[name] =
        `${FIELD_LABELS[name]} must be ${limit.toLocaleString('en-US')} characters or fewer (now ${value.length.toLocaleString('en-US')}).`;
    }
  }

  if (!SeveritySchema.safeParse(fields.severity).success) {
    errors.severity = MISSING.severity;
  }

  return errors;
}

/** Errors in form order, for the summary at the top of the form. */
export function orderedErrors(
  errors: FieldErrors,
): { field: FieldName; message: string }[] {
  return FIELD_ORDER.flatMap((field) => {
    const message = errors[field];
    return message ? [{ field, message }] : [];
  });
}

/** Adds or removes a key from the excluded list, without duplicates. */
export function setIncluded(
  excluded: readonly ExcludableKey[],
  key: ExcludableKey,
  included: boolean,
): ExcludableKey[] {
  const rest = excluded.filter((item) => item !== key);
  return included ? rest : [...rest, key];
}

function unique<T>(items: readonly T[]): T[] {
  return Array.from(new Set(items));
}
