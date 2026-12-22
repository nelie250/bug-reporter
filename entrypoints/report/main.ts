import { browser } from 'wxt/browser';

import { detailRows } from '@/lib/detail-rows.ts';
import { DRAFT_STORAGE_KEY, DraftSchema, readDraftId } from '@/lib/draft.ts';

import './style.css';

// Everything below that came from the page is set with textContent or
// img.src only. Nothing is ever inserted as HTML.

function byId(id: string): HTMLElement {
  const element = document.getElementById(id);
  if (!element) {
    throw new Error(`Report page element #${id} was not found`);
  }
  return element;
}

function showStatus(message: string): void {
  byId('status').textContent = message;
}

async function render(): Promise<void> {
  const id = readDraftId(window.location.search);
  if (!id) {
    showStatus('This report link is not valid.');
    return;
  }

  const stored = await browser.storage.session.get(DRAFT_STORAGE_KEY);
  const parsed = DraftSchema.safeParse(stored[DRAFT_STORAGE_KEY]);

  if (!parsed.success || parsed.data.id !== id) {
    showStatus(
      'This report is no longer available. Pick the element again to create a new one.',
    );
    return;
  }

  const draft = parsed.data;

  const img = byId('screenshot');
  if (img instanceof HTMLImageElement) {
    img.src = draft.screenshot;
    img.width = draft.image.width;
    img.height = draft.image.height;
  }

  byId('mark-note').hidden = draft.mark !== null;

  const list = byId('details');
  for (const row of detailRows(draft.details)) {
    const term = document.createElement('dt');
    term.textContent = row.label;
    const value = document.createElement('dd');
    value.textContent = row.value;
    list.append(term, value);
  }

  byId('status').hidden = true;
  byId('content').hidden = false;
}

render().catch(() => {
  showStatus('Could not load the report.');
});
