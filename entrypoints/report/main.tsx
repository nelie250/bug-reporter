import React from 'react';
import ReactDOM from 'react-dom/client';
import { browser } from 'wxt/browser';

import { ReportPage } from '@/components/ReportPage.tsx';
import {
  DRAFT_FORM_STORAGE_KEY,
  DRAFT_STORAGE_KEY,
  DraftSchema,
  readDraftId,
  type Draft,
} from '@/lib/draft.ts';
import {
  DraftFormSchema,
  loadDraftForm,
  type DraftForm,
} from '@/lib/report-form.ts';

import './style.css';

type LoadResult =
  { ok: true; draft: Draft; form: DraftForm } | { ok: false; message: string };

async function loadReport(): Promise<LoadResult> {
  const id = readDraftId(window.location.search);
  if (!id) {
    return { ok: false, message: 'This report link is not valid.' };
  }

  const stored = await browser.storage.session.get([
    DRAFT_STORAGE_KEY,
    DRAFT_FORM_STORAGE_KEY,
  ]);
  const draft = DraftSchema.safeParse(stored[DRAFT_STORAGE_KEY]);

  if (!draft.success || draft.data.id !== id) {
    return {
      ok: false,
      message:
        'This report is no longer available. Pick the element again to create a new one.',
    };
  }

  return {
    ok: true,
    draft: draft.data,
    form: loadDraftForm(stored[DRAFT_FORM_STORAGE_KEY], id),
  };
}

async function persist(form: DraftForm): Promise<void> {
  const parsed = DraftFormSchema.safeParse(form);
  if (!parsed.success) {
    throw new Error('The draft is not valid.');
  }
  await browser.storage.session.set({ [DRAFT_FORM_STORAGE_KEY]: parsed.data });
}

const container = document.getElementById('root');
if (!container) {
  throw new Error('Report root element #root was not found');
}
const root = ReactDOM.createRoot(container);

void loadReport()
  .catch((): LoadResult => ({
    ok: false,
    message: 'Could not load the report.',
  }))
  .then((result) => {
    root.render(
      <React.StrictMode>
        {result.ok ? (
          <ReportPage
            draft={result.draft}
            initialForm={result.form}
            persist={persist}
          />
        ) : (
          <main className="report">
            <h1>Report a bug</h1>
            <p role="status">{result.message}</p>
          </main>
        )}
      </React.StrictMode>,
    );
  });
