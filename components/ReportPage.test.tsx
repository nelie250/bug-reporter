// @vitest-environment jsdom
import {
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent, { type UserEvent } from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { buildTechnicalDetails } from '@/lib/details.ts';
import type { Draft } from '@/lib/draft.ts';
import type { RepoRef } from '@/lib/github.ts';
import {
  emptyDraftForm,
  type DraftForm,
  type ReportFields,
} from '@/lib/report-form.ts';
import { validMessage } from '@/lib/test-fixtures.ts';

import { ReportPage } from './ReportPage.tsx';

const ID = '123e4567-e89b-42d3-a456-426614174000';

function testDraft(): Draft {
  const details = buildTechnicalDetails(
    validMessage(),
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/143.0.0.0 Safari/537.36',
    new Date(0),
  );
  if (!details) {
    throw new Error('Expected details');
  }
  return {
    id: ID,
    createdAt: 0,
    screenshot: 'data:image/png;base64,iVBORw0KGgo=',
    mark: { x: 1, y: 2, width: 3, height: 4 },
    image: { width: 1280, height: 720 },
    details,
  };
}

function validFields(): ReportFields {
  return {
    repo: 'octo-org/shop',
    title: 'Save fails',
    steps: 'Click Save',
    expected: 'Saved',
    actual: 'Nothing',
    severity: 'high',
  };
}

function filledForm(change: Partial<DraftForm> = {}): DraftForm {
  return { ...emptyDraftForm(ID), fields: validFields(), ...change };
}

/** Records the order in which the page calls out, to check copy-then-open. */
function makeActions() {
  const calls: string[] = [];
  const mocks = {
    persist: vi.fn((form: DraftForm) => {
      void form;
      return Promise.resolve();
    }),
    copyScreenshot: vi.fn(() => {
      calls.push('copy:start');
      // Slower than the rest, so opening early would show up in `calls`.
      return new Promise<void>((resolve) => {
        setTimeout(() => {
          calls.push('copy:done');
          resolve();
        }, 20);
      });
    }),
    saveRepo: vi.fn((repo: RepoRef) => {
      calls.push(`saveRepo:${repo.owner}/${repo.repo}`);
      return Promise.resolve();
    }),
    openIssue: vi.fn((url: string) => {
      void url;
      calls.push('open');
      return Promise.resolve();
    }),
    discard: vi.fn(() => Promise.resolve()),
  };
  return { calls, mocks };
}

function renderPage(
  initialForm: DraftForm = emptyDraftForm(ID),
  draft: Draft = testDraft(),
) {
  const { calls, mocks } = makeActions();
  const user = userEvent.setup();
  render(
    <ReportPage draft={draft} initialForm={initialForm} actions={mocks} />,
  );
  return { user, calls, mocks };
}

function errorSummary(): HTMLElement {
  return screen.getByRole('alert');
}

async function clickCreate(user: UserEvent): Promise<void> {
  await user.click(screen.getByRole('button', { name: 'Create issue' }));
}

afterEach(() => {
  cleanup();
});

describe('ReportPage: validation', () => {
  it('shows no errors before the first submit', () => {
    renderPage();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(
      screen.getByLabelText('Title').getAttribute('aria-invalid'),
    ).toBeNull();
  });

  it('an empty submit shows 6 errors, focuses the summary and opens nothing', async () => {
    const { user, mocks } = renderPage();

    await clickCreate(user);

    const summary = errorSummary();
    expect(within(summary).getByRole('heading').textContent).toBe(
      'There are 6 problems with the report',
    );
    expect(within(summary).getAllByRole('link')).toHaveLength(6);
    expect(document.activeElement).toBe(summary);

    const title = screen.getByLabelText('Title');
    expect(title.getAttribute('aria-invalid')).toBe('true');
    const describedBy = title.getAttribute('aria-describedby') ?? '';
    expect(document.getElementById(describedBy)?.textContent).toBe(
      'Enter a title.',
    );
    expect(mocks.copyScreenshot).not.toHaveBeenCalled();
    expect(mocks.openIssue).not.toHaveBeenCalled();
  });

  it.each([
    ['GitHub repository', 'field-repo'],
    ['Title', 'field-title'],
    ['Steps to reproduce', 'field-steps'],
    ['Expected result', 'field-expected'],
    ['Actual result', 'field-actual'],
    ['Severity', 'field-severity-critical'],
  ])('the summary link for %s focuses its field', async (label, id) => {
    const { user } = renderPage();
    await clickCreate(user);

    const link = within(errorSummary()).getByRole('link', {
      name: new RegExp(`^${label}:`),
    });
    await user.click(link);

    expect(document.activeElement?.id).toBe(id);
  });

  it('updates errors as you type after the first submit', async () => {
    const { user } = renderPage();
    await clickCreate(user);

    await user.type(screen.getByLabelText('Title'), 'Save fails');

    expect(within(errorSummary()).getByRole('heading').textContent).toBe(
      'There are 5 problems with the report',
    );
    expect(
      screen.getByLabelText('Title').getAttribute('aria-invalid'),
    ).toBeNull();

    await user.clear(screen.getByLabelText('Title'));
    expect(within(errorSummary()).getAllByRole('link')).toHaveLength(6);

    await user.type(screen.getByLabelText('Title'), 'a'.repeat(121));
    expect(
      within(errorSummary()).getByRole('link', { name: /^Title:/ }).textContent,
    ).toBe('Title: Title must be 120 characters or fewer (now 121).');
  });

  it('shows an error for a repository that is not owner/repository', async () => {
    const { user, mocks } = renderPage(
      filledForm({ fields: { ...validFields(), repo: '' } }),
    );

    await user.type(screen.getByLabelText('GitHub repository'), 'octo-org');
    await clickCreate(user);

    expect(
      within(errorSummary()).getByRole('link', { name: /^GitHub repository:/ })
        .textContent,
    ).toBe(
      'GitHub repository: Use the form owner/repository, for example octo-org/shop.',
    );
    expect(
      screen.getByLabelText('GitHub repository').getAttribute('aria-invalid'),
    ).toBe('true');
    expect(mocks.openIssue).not.toHaveBeenCalled();
  });
});

describe('ReportPage: creating the issue', () => {
  it('finishes copying the screenshot before opening GitHub', async () => {
    const { user, calls, mocks } = renderPage(filledForm());

    await clickCreate(user);

    await waitFor(() => {
      expect(mocks.openIssue).toHaveBeenCalledTimes(1);
    });
    expect(calls).toEqual([
      'copy:start',
      'copy:done',
      'saveRepo:octo-org/shop',
      'open',
    ]);
    const url = mocks.openIssue.mock.lastCall?.[0] ?? '';
    expect(url).toMatch(
      /^https:\/\/github\.com\/octo-org\/shop\/issues\/new\?title=Save%20fails&body=/,
    );
    expect(
      screen.getByText(/The screenshot is on your clipboard/),
    ).toBeTruthy();
  });

  it('opens GitHub only after a failed copy, and offers the download', async () => {
    const { user, calls, mocks } = renderPage(filledForm());
    mocks.copyScreenshot.mockImplementation(() => {
      calls.push('copy:start');
      return new Promise<void>((_resolve, reject) => {
        setTimeout(() => {
          calls.push('copy:failed');
          reject(new Error('Document is not focused.'));
        }, 20);
      });
    });

    await clickCreate(user);

    await waitFor(() => {
      expect(mocks.openIssue).toHaveBeenCalledTimes(1);
    });
    expect(calls).toEqual([
      'copy:start',
      'copy:failed',
      'saveRepo:octo-org/shop',
      'open',
    ]);
    expect(screen.getByText(/could not be copied/)).toBeTruthy();
    const download = screen.getByRole('link', {
      name: 'Download the screenshot',
    });
    expect(download.classList.contains('highlight')).toBe(true);
    expect(download.getAttribute('download')).toBe('bug-screenshot.png');
  });

  it('does not copy the screenshot when it is excluded', async () => {
    const { user, mocks } = renderPage(
      filledForm({ excluded: ['screenshot'] }),
    );

    expect(
      screen.queryByRole('link', { name: 'Download the screenshot' }),
    ).toBeNull();
    await clickCreate(user);

    await waitFor(() => {
      expect(mocks.openIssue).toHaveBeenCalledTimes(1);
    });
    expect(mocks.copyScreenshot).not.toHaveBeenCalled();
    expect(mocks.openIssue.mock.lastCall?.[0]).not.toMatch(/Screenshot/);
  });

  it('still opens GitHub when the repository cannot be remembered', async () => {
    const { user, mocks } = renderPage(filledForm());
    mocks.saveRepo.mockImplementation(() => Promise.reject(new Error('quota')));

    await clickCreate(user);

    await waitFor(() => {
      expect(mocks.openIssue).toHaveBeenCalledTimes(1);
    });
  });

  it('switches to "Open GitHub again" so a second issue is deliberate', async () => {
    const { user, mocks } = renderPage(filledForm());

    await clickCreate(user);

    const again = await screen.findByRole('button', {
      name: 'Open GitHub again',
    });
    expect(screen.queryByRole('button', { name: 'Create issue' })).toBeNull();
    const noteId = again.getAttribute('aria-describedby') ?? '';
    expect(document.getElementById(noteId)?.textContent).toMatch(
      /An issue tab was already opened/,
    );
    expect(document.activeElement?.textContent).toBe(
      'GitHub opened in a new tab',
    );
    await waitFor(() => {
      expect(typeof mocks.persist.mock.lastCall?.[0].issueOpenedAt).toBe(
        'number',
      );
    });

    await user.click(again);
    await waitFor(() => {
      expect(mocks.openIssue).toHaveBeenCalledTimes(2);
    });
  });

  it('shows "Open GitHub again" for a restored report that was already opened', () => {
    renderPage(filledForm({ issueOpenedAt: 1_700_000_000_000 }));
    expect(
      screen.getByRole('button', { name: 'Open GitHub again' }),
    ).toBeTruthy();
  });

  it('names the fields that were shortened to fit the link', async () => {
    const long = 'ü'.repeat(5000);
    const { user, mocks } = renderPage(
      filledForm({
        fields: { ...validFields(), steps: long, expected: long, actual: 'x' },
      }),
    );

    await clickCreate(user);

    await waitFor(() => {
      expect(mocks.openIssue).toHaveBeenCalledTimes(1);
    });
    expect(
      (mocks.openIssue.mock.lastCall?.[0] ?? '').length,
    ).toBeLessThanOrEqual(8000);
    expect(
      screen.getByText(/were shortened/).textContent?.replace(/\s+/g, ' '),
    ).toMatch(
      /To fit in a GitHub link, Steps to reproduce, Expected result were shortened/,
    );
  });

  it('shows an error and opens nothing when the report cannot fit', async () => {
    const draft = testDraft();
    const huge = '😢'.repeat(400);
    draft.details = {
      ...draft.details,
      pageUrl: `https://shop.example/${huge}`,
      language: huge,
      element: { ...draft.details.element, selector: huge, role: huge },
    };
    const { user, mocks } = renderPage(filledForm(), draft);

    await clickCreate(user);

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toMatch(/too long for a GitHub link/);
    expect(document.activeElement).toBe(alert);
    expect(mocks.copyScreenshot).not.toHaveBeenCalled();
    expect(mocks.openIssue).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Create issue' })).toBeTruthy();
  });

  it('shows an error when the GitHub tab cannot be opened', async () => {
    const { user, mocks } = renderPage(filledForm());
    mocks.openIssue.mockImplementation(() =>
      Promise.reject(new Error('No tab')),
    );

    await clickCreate(user);

    expect((await screen.findByRole('alert')).textContent).toMatch(
      /could not be opened/,
    );
    expect(screen.getByRole('button', { name: 'Create issue' })).toBeTruthy();
  });
});

describe('ReportPage: discarding', () => {
  it('asks first, then deletes the report and stops saving', async () => {
    const { user, mocks } = renderPage(filledForm());

    await user.click(screen.getByRole('button', { name: 'Discard report' }));
    const confirm = screen.getByRole('button', { name: 'Yes, discard' });
    expect(document.activeElement).toBe(confirm);
    expect(mocks.discard).not.toHaveBeenCalled();

    await user.click(confirm);

    expect((await screen.findByRole('status')).textContent).toMatch(
      /The report was discarded/,
    );
    expect(mocks.discard).toHaveBeenCalledTimes(1);
    mocks.persist.mockClear();
    window.dispatchEvent(new Event('pagehide'));
    expect(mocks.persist).not.toHaveBeenCalled();
  });

  it('keeps the report and returns focus when the tester changes their mind', async () => {
    const { user, mocks } = renderPage(filledForm());

    await user.click(screen.getByRole('button', { name: 'Discard report' }));
    await user.click(screen.getByRole('button', { name: 'Keep the report' }));

    expect(document.activeElement).toBe(
      screen.getByRole('button', { name: 'Discard report' }),
    );
    expect(mocks.discard).not.toHaveBeenCalled();
    expect(screen.getByLabelText('Title')).toHaveProperty(
      'value',
      'Save fails',
    );
  });

  it('shows an error when discarding fails', async () => {
    const { user, mocks } = renderPage(filledForm());
    mocks.discard.mockImplementation(() => Promise.reject(new Error('x')));

    await user.click(screen.getByRole('button', { name: 'Discard report' }));
    await user.click(screen.getByRole('button', { name: 'Yes, discard' }));

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toMatch(/could not be discarded/);
    expect(document.activeElement).toBe(alert);
  });
});

describe('ReportPage: include toggles', () => {
  it('excludes and re-includes the screenshot', async () => {
    const { user, mocks } = renderPage();
    const toggle = screen.getByRole('checkbox', {
      name: 'Include the screenshot in the report',
    });
    const figure = screen.getByRole('img').closest('figure');

    expect(toggle).toHaveProperty('checked', true);
    await user.click(toggle);

    expect(toggle).toHaveProperty('checked', false);
    expect(figure?.classList.contains('excluded')).toBe(true);
    expect(screen.getAllByText('Not included')).toHaveLength(1);
    await waitFor(() => {
      expect(mocks.persist.mock.lastCall?.[0].excluded).toEqual(['screenshot']);
    });

    await user.click(toggle);
    expect(toggle).toHaveProperty('checked', true);
    expect(figure?.classList.contains('excluded')).toBe(false);
    expect(screen.queryByText('Not included')).toBeNull();
  });

  it('excludes a technical detail and keeps its value readable by name', async () => {
    const { user, mocks } = renderPage();
    const pageUrl = screen.getByRole('checkbox', { name: 'Page URL' });

    expect(pageUrl.getAttribute('aria-describedby')).toBe('value-pageUrl');
    await user.click(pageUrl);

    expect(pageUrl.closest('li')?.classList.contains('excluded')).toBe(true);
    await waitFor(() => {
      expect(mocks.persist.mock.lastCall?.[0].excluded).toEqual(['pageUrl']);
    });
  });
});

describe('ReportPage: drafts', () => {
  it('restores a saved draft', () => {
    renderPage({
      draftId: ID,
      fields: {
        repo: 'octo-org/shop',
        title: 'Saved title',
        steps: 'Saved steps',
        expected: 'Saved expected',
        actual: 'Saved actual',
        severity: 'medium',
      },
      excluded: ['screenshot', 'role'],
      issueOpenedAt: null,
      excludedConsole: [],
    });

    expect(screen.getByLabelText('GitHub repository')).toHaveProperty(
      'value',
      'octo-org/shop',
    );
    expect(screen.getByLabelText('Title')).toHaveProperty(
      'value',
      'Saved title',
    );
    expect(screen.getByLabelText('Steps to reproduce')).toHaveProperty(
      'value',
      'Saved steps',
    );
    expect(screen.getByLabelText('Expected result')).toHaveProperty(
      'value',
      'Saved expected',
    );
    expect(screen.getByLabelText('Actual result')).toHaveProperty(
      'value',
      'Saved actual',
    );
    expect(screen.getByLabelText('Medium')).toHaveProperty('checked', true);
    expect(
      screen.getByRole('checkbox', {
        name: 'Include the screenshot in the report',
      }),
    ).toHaveProperty('checked', false);
    expect(screen.getByRole('checkbox', { name: 'Role' })).toHaveProperty(
      'checked',
      false,
    );
    expect(screen.getByRole('checkbox', { name: 'Tag' })).toHaveProperty(
      'checked',
      true,
    );
    expect(screen.getAllByText('Not included')).toHaveLength(2);
    expect(screen.getByRole('button', { name: 'Create issue' })).toBeTruthy();
  });

  it('saves the latest text after typing', async () => {
    const { user, mocks } = renderPage();

    await user.type(screen.getByLabelText('Title'), 'Hi');

    await waitFor(() => {
      expect(mocks.persist).toHaveBeenCalled();
    });
    const saved = mocks.persist.mock.lastCall?.[0];
    expect(saved?.draftId).toBe(ID);
    expect(saved?.fields.title).toBe('Hi');
  });

  it('saves straight away when the tab is hidden', async () => {
    const { user, mocks } = renderPage();
    await user.type(screen.getByLabelText('Title'), 'X');
    mocks.persist.mockClear();

    window.dispatchEvent(new Event('pagehide'));

    expect(mocks.persist).toHaveBeenCalledTimes(1);
  });

  it('shows a warning when saving fails', async () => {
    const { user, mocks } = renderPage();
    mocks.persist.mockImplementation(() => Promise.reject(new Error('quota')));

    await user.type(screen.getByLabelText('Title'), 'X');

    expect((await screen.findByRole('alert')).textContent).toMatch(
      /could not be saved/,
    );
  });
});

function draftWithErrors(): Draft {
  const draft = testDraft();
  return {
    ...draft,
    details: {
      ...draft.details,
      consoleRecording: 'on',
      consoleErrors: [
        {
          kind: 'console.error',
          message: 'Save failed: [redacted]',
          stack: ['at save (app.js:10:5)'],
          at: 1,
          count: 3,
        },
        {
          kind: 'unhandledrejection',
          message: '<img src=x onerror=alert(1)> ```',
          stack: [],
          at: 2,
          count: 1,
        },
      ],
    },
  };
}

describe('ReportPage: console errors', () => {
  it('says recording was off, with no toggles', () => {
    renderPage();
    expect(
      screen.getByRole('heading', { name: 'Console errors' }),
    ).toBeTruthy();
    expect(screen.getByText(/Console recording was off/)).toBeTruthy();
    expect(screen.queryByRole('checkbox', { name: /^Error \d/ })).toBeNull();
  });

  it('says when recording was on but nothing was recorded', () => {
    const draft = testDraft();
    renderPage(emptyDraftForm(ID), {
      ...draft,
      details: { ...draft.details, consoleRecording: 'on' },
    });
    expect(
      screen.getByRole('heading', { name: 'Console errors (0)' }),
    ).toBeTruthy();
    expect(
      screen.getByText('No console errors were recorded on this page.'),
    ).toBeTruthy();
  });

  it('lists each error as text with its own Include toggle', () => {
    renderPage(emptyDraftForm(ID), draftWithErrors());

    expect(
      screen.getByRole('heading', { name: 'Console errors (2)' }),
    ).toBeTruthy();
    const first = screen.getByRole('checkbox', {
      name: 'Error 1: console.error (3 times)',
    });
    expect(first).toHaveProperty('checked', true);
    expect(first.getAttribute('aria-describedby')).toBe('console-text-0');
    expect(document.getElementById('console-text-0')?.textContent).toBe(
      'Save failed: [redacted]\nat save (app.js:10:5)',
    );
    expect(
      screen.getByRole('checkbox', {
        name: 'Error 2: Unhandled promise rejection',
      }),
    ).toBeTruthy();
  });

  it('shows hostile error text as text, not HTML', () => {
    renderPage(emptyDraftForm(ID), draftWithErrors());
    const pre = document.getElementById('console-text-1');
    expect(pre?.tagName).toBe('PRE');
    expect(pre?.textContent).toBe('<img src=x onerror=alert(1)> ```');
    expect(pre?.querySelector('img')).toBeNull();
  });

  it('excludes an error, saves that, and leaves it out of the issue', async () => {
    const { user, mocks } = renderPage(filledForm(), draftWithErrors());
    const second = screen.getByRole('checkbox', {
      name: 'Error 2: Unhandled promise rejection',
    });

    await user.click(second);

    expect(second.closest('li')?.classList.contains('excluded')).toBe(true);
    await waitFor(() => {
      expect(mocks.persist.mock.lastCall?.[0].excludedConsole).toEqual([1]);
    });

    await clickCreate(user);
    await waitFor(() => {
      expect(mocks.openIssue).toHaveBeenCalledTimes(1);
    });
    const body =
      new URL(mocks.openIssue.mock.lastCall?.[0] ?? '').searchParams.get(
        'body',
      ) ?? '';
    expect(body).toContain('Save failed: [redacted]');
    expect(body).not.toContain('onerror');
  });

  it('restores excluded errors from a saved draft', () => {
    renderPage(filledForm({ excludedConsole: [0] }), draftWithErrors());
    expect(
      screen.getByRole('checkbox', {
        name: 'Error 1: console.error (3 times)',
      }),
    ).toHaveProperty('checked', false);
    expect(
      screen.getByRole('checkbox', {
        name: 'Error 2: Unhandled promise rejection',
      }),
    ).toHaveProperty('checked', true);
  });
});
