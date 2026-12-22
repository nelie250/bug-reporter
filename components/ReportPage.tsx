import { useEffect, useRef, useState, type FormEvent } from 'react';

import { createDebouncer, type Debouncer } from '@/lib/debounce.ts';
import type { ExcludableKey } from '@/lib/detail-rows.ts';
import type { Draft } from '@/lib/draft.ts';
import {
  FIELD_LABELS,
  orderedErrors,
  setIncluded,
  validateReport,
  type DraftForm,
  type FieldName,
  type ReportFields,
} from '@/lib/report-form.ts';

import { fieldInputId, ReportForm } from './ReportForm.tsx';
import { TechnicalDetails } from './TechnicalDetails.tsx';

const SAVE_DELAY_MS = 400;

interface ReportPageProps {
  draft: Draft;
  initialForm: DraftForm;
  /** Saves the form to session storage. Rejects when saving fails. */
  persist: (form: DraftForm) => Promise<void>;
}

export function ReportPage({ draft, initialForm, persist }: ReportPageProps) {
  const [form, setForm] = useState(initialForm);
  const [submitted, setSubmitted] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [ready, setReady] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);

  const latest = useRef(initialForm);
  const debouncer = useRef<Debouncer | null>(null);
  const summary = useRef<HTMLDivElement>(null);

  // Save after a pause in typing, and right away when the tab is hidden or
  // closed, so the draft survives closing the form.
  useEffect(() => {
    const saver = createDebouncer(() => {
      persist(latest.current).then(
        () => setSaveFailed(false),
        () => setSaveFailed(true),
      );
    }, SAVE_DELAY_MS);
    debouncer.current = saver;

    const flush = (): void => saver.flush();
    const onVisibility = (): void => {
      if (document.visibilityState === 'hidden') {
        saver.flush();
      }
    };

    window.addEventListener('pagehide', flush);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('pagehide', flush);
      document.removeEventListener('visibilitychange', onVisibility);
      saver.flush();
      debouncer.current = null;
    };
  }, [persist]);

  // Move focus to the error summary after each failed submit.
  useEffect(() => {
    if (attempt > 0) {
      summary.current?.focus();
    }
  }, [attempt]);

  const update = (next: DraftForm): void => {
    latest.current = next;
    setForm(next);
    setReady(false);
    debouncer.current?.schedule();
  };

  const changeField = <K extends FieldName>(
    name: K,
    value: ReportFields[K],
  ): void => {
    update({ ...form, fields: { ...form.fields, [name]: value } });
  };

  const toggle = (key: ExcludableKey, included: boolean): void => {
    update({ ...form, excluded: setIncluded(form.excluded, key, included) });
  };

  const errors = submitted ? validateReport(form.fields) : {};
  const errorList = orderedErrors(errors);

  const submit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    setSubmitted(true);
    debouncer.current?.flush();

    if (orderedErrors(validateReport(form.fields)).length > 0) {
      setReady(false);
      setAttempt((count) => count + 1);
      return;
    }

    setReady(true);
  };

  return (
    <main className="report">
      <h1>Report a bug</h1>
      <p className="page-url">
        Page: <span className="value">{draft.details.pageUrl}</span>
      </p>

      {saveFailed && (
        <p className="warning" role="alert">
          Your draft could not be saved. Keep this tab open until you finish.
        </p>
      )}

      <form noValidate onSubmit={submit}>
        {errorList.length > 0 && (
          <div
            ref={summary}
            className="error-summary"
            role="alert"
            tabIndex={-1}
            aria-labelledby="error-summary-title"
          >
            <h2 id="error-summary-title">
              {errorList.length === 1
                ? 'There is 1 problem with the report'
                : `There are ${errorList.length} problems with the report`}
            </h2>
            <ul>
              {errorList.map(({ field, message }) => (
                <li key={field}>
                  <a
                    href={`#${fieldInputId(field)}`}
                    onClick={(event) => {
                      event.preventDefault();
                      document.getElementById(fieldInputId(field))?.focus();
                    }}
                  >
                    {FIELD_LABELS[field]}: {message}
                  </a>
                </li>
              ))}
            </ul>
          </div>
        )}

        <ReportForm
          fields={form.fields}
          errors={errors}
          onChange={changeField}
        />

        <TechnicalDetails
          draft={draft}
          excluded={form.excluded}
          onToggle={toggle}
        />

        <div className="actions">
          <button type="submit">Create issue</button>
          {ready && (
            <p role="status" className="ready">
              The report is complete. Creating the GitHub issue arrives in the
              next version.
            </p>
          )}
        </div>
      </form>
    </main>
  );
}
