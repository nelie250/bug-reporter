import { useEffect, useRef, useState, type FormEvent } from 'react';

import { createDebouncer, type Debouncer } from '@/lib/debounce.ts';
import type { ExcludableKey } from '@/lib/detail-rows.ts';
import { screenshotFileName, type Draft } from '@/lib/draft.ts';
import { parseRepo, type RepoRef } from '@/lib/github.ts';
import {
  fitIssue,
  SHORTENED_LABELS,
  type ShortenableField,
} from '@/lib/issue-markdown.ts';
import {
  completeFields,
  FIELD_LABELS,
  orderedErrors,
  setConsoleIncluded,
  setIncluded,
  validateReport,
  type DraftForm,
  type FieldName,
  type ReportFields,
} from '@/lib/report-form.ts';

import { fieldInputId, ReportForm } from './ReportForm.tsx';
import { TechnicalDetails } from './TechnicalDetails.tsx';

const SAVE_DELAY_MS = 400;

/** Everything the page does outside React. Each may reject on failure. */
export interface ReportActions {
  /** Saves the form to session storage. */
  persist: (form: DraftForm) => Promise<void>;
  /**
   * Copies the screenshot to the clipboard. Called first, straight from the
   * click, because the clipboard needs the page to have focus.
   */
  copyScreenshot: () => Promise<void>;
  /** Remembers the repository for the reported page's site. */
  saveRepo: (repo: RepoRef) => Promise<void>;
  /** Opens the new-issue link in a new tab. */
  openIssue: (url: string) => Promise<void>;
  /** Deletes the capture and the form from session storage. */
  discard: () => Promise<void>;
}

interface ReportPageProps {
  draft: Draft;
  initialForm: DraftForm;
  actions: ReportActions;
}

type CopyState = 'copied' | 'failed' | 'skipped';

interface CreateResult {
  copy: CopyState;
  shortened: ShortenableField[];
}

type Phase = 'editing' | 'creating' | 'confirm-discard' | 'discarded';

export function ReportPage({ draft, initialForm, actions }: ReportPageProps) {
  const [form, setForm] = useState(initialForm);
  const [submitted, setSubmitted] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [saveFailed, setSaveFailed] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [result, setResult] = useState<CreateResult | null>(null);
  const [phase, setPhase] = useState<Phase>('editing');

  const latest = useRef(initialForm);
  const debouncer = useRef<Debouncer | null>(null);
  const stopped = useRef(false);
  const summary = useRef<HTMLDivElement>(null);
  const problemBox = useRef<HTMLDivElement>(null);
  const resultHeading = useRef<HTMLHeadingElement>(null);
  const discardButton = useRef<HTMLButtonElement>(null);
  const confirmButton = useRef<HTMLButtonElement>(null);
  const wasConfirming = useRef(false);
  const { persist } = actions;

  // Save after a pause in typing, and right away when the tab is hidden or
  // closed, so the draft survives closing the form.
  useEffect(() => {
    const saver = createDebouncer(() => {
      if (stopped.current) {
        return;
      }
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

  // Move focus to the error summary or the problem after each failed submit.
  useEffect(() => {
    if (attempt > 0) {
      (summary.current ?? problemBox.current)?.focus();
    }
  }, [attempt]);

  // After opening GitHub, move focus to the next steps.
  useEffect(() => {
    if (result) {
      resultHeading.current?.focus();
    }
  }, [result]);

  // Keep focus in place when the discard question appears and goes away.
  useEffect(() => {
    if (phase === 'confirm-discard') {
      wasConfirming.current = true;
      confirmButton.current?.focus();
    } else if (phase === 'editing' && wasConfirming.current) {
      wasConfirming.current = false;
      discardButton.current?.focus();
    }
  }, [phase]);

  const update = (next: DraftForm): void => {
    latest.current = next;
    setForm(next);
    debouncer.current?.schedule();
  };

  const changeField = <K extends FieldName>(
    name: K,
    value: ReportFields[K],
  ): void => {
    update({
      ...latest.current,
      fields: { ...latest.current.fields, [name]: value },
    });
  };

  const toggle = (key: ExcludableKey, included: boolean): void => {
    update({
      ...latest.current,
      excluded: setIncluded(latest.current.excluded, key, included),
    });
  };

  const toggleConsole = (index: number, included: boolean): void => {
    update({
      ...latest.current,
      excludedConsole: setConsoleIncluded(
        latest.current.excludedConsole,
        index,
        included,
      ),
    });
  };

  const fail = (message: string): void => {
    setProblem(message);
    setAttempt((count) => count + 1);
  };

  const create = async (
    fields: NonNullable<ReturnType<typeof completeFields>>,
    repo: RepoRef,
  ): Promise<void> => {
    const fit = fitIssue({
      repo,
      fields,
      details: draft.details,
      excluded: form.excluded,
      excludedConsole: form.excludedConsole,
    });
    if (!fit.ok) {
      fail(fit.error);
      return;
    }

    setPhase('creating');

    // Copy first, while this page still has focus: opening the tab moves
    // focus away and the clipboard would refuse the write.
    let copy: CopyState = 'skipped';
    if (!form.excluded.includes('screenshot')) {
      try {
        await actions.copyScreenshot();
        copy = 'copied';
      } catch {
        copy = 'failed';
      }
    }

    try {
      await actions.saveRepo(repo);
    } catch {
      // Remembering the repository is a convenience; the issue can still open.
    }

    try {
      await actions.openIssue(fit.url);
    } catch {
      setPhase('editing');
      fail('GitHub could not be opened in a new tab. Try again.');
      return;
    }

    update({ ...latest.current, issueOpenedAt: Date.now() });
    debouncer.current?.flush();
    setPhase('editing');
    setResult({ copy, shortened: fit.shortened });
  };

  const submit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    if (phase === 'creating') {
      return;
    }
    setSubmitted(true);
    setProblem(null);
    debouncer.current?.flush();

    const fields = completeFields(form.fields);
    const repo = parseRepo(form.fields.repo);
    if (!fields || !repo.ok) {
      setAttempt((count) => count + 1);
      return;
    }

    void create(fields, repo.ref);
  };

  const confirmDiscard = async (): Promise<void> => {
    stopped.current = true;
    debouncer.current?.cancel();
    try {
      await actions.discard();
      setPhase('discarded');
    } catch {
      stopped.current = false;
      // Focus goes to the problem message, not back to the Discard button.
      wasConfirming.current = false;
      setPhase('editing');
      fail('The report could not be discarded. Try again.');
    }
  };

  if (phase === 'discarded') {
    return (
      <main className="report">
        <h1>Report a bug</h1>
        <p role="status">
          The report was discarded. Pick an element again to start a new one.
          You can close this tab.
        </p>
      </main>
    );
  }

  const errors = submitted ? validateReport(form.fields) : {};
  const errorList = orderedErrors(errors);
  const opened = form.issueOpenedAt !== null;
  const screenshotIncluded = !form.excluded.includes('screenshot');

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

      {result && (
        <section className="result" aria-labelledby="result-title">
          <h2 id="result-title" ref={resultHeading} tabIndex={-1}>
            GitHub opened in a new tab
          </h2>
          {result.copy === 'copied' && (
            <p>
              The screenshot is on your clipboard. In the GitHub tab, click
              where it says “Paste the screenshot here” and press Ctrl+V (⌘V on
              a Mac).
            </p>
          )}
          {result.copy === 'failed' && (
            <p className="warning">
              The screenshot could not be copied. Download it below, then drag
              the file into the issue description on GitHub.
            </p>
          )}
          {result.shortened.length > 0 && (
            <p className="warning">
              To fit in a GitHub link,{' '}
              {result.shortened
                .map((field) => SHORTENED_LABELS[field])
                .join(', ')}{' '}
              {result.shortened.length === 1 ? 'was' : 'were'} shortened. Copy
              the full text from this page into the issue.
            </p>
          )}
          <p>
            If GitHub shows an empty form or a list of templates, this
            repository does not accept filled-in links. Copy the text from this
            page instead.
          </p>
        </section>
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

        {problem && errorList.length === 0 && (
          <div
            ref={problemBox}
            className="error-summary"
            role="alert"
            tabIndex={-1}
          >
            <p>{problem}</p>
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
          excludedConsole={form.excludedConsole}
          onToggleConsole={toggleConsole}
        />

        <div className="actions">
          {opened && (
            <p className="note" id="opened-note">
              An issue tab was already opened for this report. Open GitHub again
              only if you closed it before submitting the issue.
            </p>
          )}
          <div className="buttons">
            <button
              type="submit"
              disabled={phase === 'creating'}
              aria-describedby={opened ? 'opened-note' : undefined}
            >
              {opened ? 'Open GitHub again' : 'Create issue'}
            </button>
            {screenshotIncluded && (
              <a
                className={
                  result?.copy === 'failed' ? 'download highlight' : 'download'
                }
                href={draft.screenshot}
                download={screenshotFileName(draft.screenshot)}
              >
                Download the screenshot
              </a>
            )}
            {phase !== 'confirm-discard' && (
              <button
                ref={discardButton}
                type="button"
                className="secondary"
                onClick={() => setPhase('confirm-discard')}
              >
                Discard report
              </button>
            )}
          </div>
          {phase === 'confirm-discard' && (
            <div
              className="confirm"
              role="group"
              aria-labelledby="confirm-text"
            >
              <p id="confirm-text">
                Discard this report? The text and screenshot will be deleted.
              </p>
              <button
                ref={confirmButton}
                type="button"
                onClick={() => void confirmDiscard()}
              >
                Yes, discard
              </button>
              <button
                type="button"
                className="secondary"
                onClick={() => setPhase('editing')}
              >
                Keep the report
              </button>
            </div>
          )}
        </div>
      </form>
    </main>
  );
}
