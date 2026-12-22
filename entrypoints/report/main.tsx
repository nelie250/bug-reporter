import React from 'react';
import ReactDOM from 'react-dom/client';
import { browser } from 'wxt/browser';

import { ReportPage, type ReportActions } from '@/components/ReportPage.tsx';
import {
  DRAFT_FORM_STORAGE_KEY,
  DRAFT_STORAGE_KEY,
  DraftSchema,
  readDraftId,
  type Draft,
} from '@/lib/draft.ts';
import {
  formatRepo,
  getRepoForSite,
  readRepoBySite,
  REPO_BY_SITE_STORAGE_KEY,
  RepoBySiteSchema,
  setRepoForSite,
  siteKey,
  type RepoRef,
} from '@/lib/github.ts';
import {
  DraftFormSchema,
  loadDraftForm,
  prefillRepo,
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

  const [stored, local] = await Promise.all([
    browser.storage.session.get([DRAFT_STORAGE_KEY, DRAFT_FORM_STORAGE_KEY]),
    browser.storage.local.get(REPO_BY_SITE_STORAGE_KEY),
  ]);
  const draft = DraftSchema.safeParse(stored[DRAFT_STORAGE_KEY]);

  if (!draft.success || draft.data.id !== id) {
    return {
      ok: false,
      message:
        'This report is no longer available. Pick the element again to create a new one.',
    };
  }

  const site = siteKey(draft.data.details.pageUrl);
  const remembered = site
    ? getRepoForSite(readRepoBySite(local[REPO_BY_SITE_STORAGE_KEY]), site)
    : null;

  return {
    ok: true,
    draft: draft.data,
    form: prefillRepo(
      loadDraftForm(stored[DRAFT_FORM_STORAGE_KEY], id),
      remembered,
    ),
  };
}

async function persist(form: DraftForm): Promise<void> {
  const parsed = DraftFormSchema.safeParse(form);
  if (!parsed.success) {
    throw new Error('The draft is not valid.');
  }
  await browser.storage.session.set({ [DRAFT_FORM_STORAGE_KEY]: parsed.data });
}

/** The screenshot as PNG, the only image type the clipboard accepts. */
async function toPngBlob(dataUrl: string): Promise<Blob> {
  const response = await fetch(dataUrl);
  const blob = await response.blob();
  if (blob.type === 'image/png') {
    return blob;
  }

  const bitmap = await createImageBitmap(blob);
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
  const context = canvas.getContext('2d');
  if (!context) {
    bitmap.close();
    throw new Error('Could not convert the screenshot.');
  }
  context.drawImage(bitmap, 0, 0);
  bitmap.close();
  return canvas.convertToBlob({ type: 'image/png' });
}

function createActions(draft: Draft): ReportActions {
  return {
    persist,

    // The ClipboardItem takes a promise, so clipboard.write() is called right
    // away, inside the click, while the page has focus.
    copyScreenshot: () =>
      navigator.clipboard.write([
        new ClipboardItem({ 'image/png': toPngBlob(draft.screenshot) }),
      ]),

    saveRepo: async (repo: RepoRef) => {
      const site = siteKey(draft.details.pageUrl);
      if (!site) {
        return;
      }
      const stored = await browser.storage.local.get(REPO_BY_SITE_STORAGE_KEY);
      const next = RepoBySiteSchema.safeParse(
        setRepoForSite(
          readRepoBySite(stored[REPO_BY_SITE_STORAGE_KEY]),
          site,
          formatRepo(repo),
        ),
      );
      if (!next.success) {
        throw new Error('The repository list is not valid.');
      }
      await browser.storage.local.set({
        [REPO_BY_SITE_STORAGE_KEY]: next.data,
      });
    },

    openIssue: async (url: string) => {
      await browser.tabs.create({ url });
    },

    discard: () =>
      browser.storage.session.remove([
        DRAFT_STORAGE_KEY,
        DRAFT_FORM_STORAGE_KEY,
      ]),
  };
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
            actions={createActions(result.draft)}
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
