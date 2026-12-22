// @vitest-environment jsdom
import {
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { buildTechnicalDetails } from '@/lib/details.ts';
import type { Draft } from '@/lib/draft.ts';
import { emptyDraftForm, type DraftForm } from '@/lib/report-form.ts';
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

function renderPage(initialForm: DraftForm = emptyDraftForm(ID)) {
  const persist = vi.fn((form: DraftForm) => {
    void form;
    return Promise.resolve();
  });
  const user = userEvent.setup();
  render(
    <ReportPage
      draft={testDraft()}
      initialForm={initialForm}
      persist={persist}
    />,
  );
  return { user, persist };
}

function errorSummary(): HTMLElement {
  return screen.getByRole('alert');
}

afterEach(() => {
  cleanup();
});

describe('ReportPage: submitting', () => {
  it('shows no errors before the first submit', () => {
    renderPage();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(
      screen.getByLabelText('Title').getAttribute('aria-invalid'),
    ).toBeNull();
  });

  it('an empty submit shows 5 errors and focuses the summary', async () => {
    const { user } = renderPage();

    await user.click(screen.getByRole('button', { name: 'Create issue' }));

    const summary = errorSummary();
    expect(within(summary).getByRole('heading').textContent).toBe(
      'There are 5 problems with the report',
    );
    expect(within(summary).getAllByRole('link')).toHaveLength(5);
    expect(document.activeElement).toBe(summary);

    const title = screen.getByLabelText('Title');
    expect(title.getAttribute('aria-invalid')).toBe('true');
    const describedBy = title.getAttribute('aria-describedby') ?? '';
    expect(document.getElementById(describedBy)?.textContent).toBe(
      'Enter a title.',
    );
    expect(screen.queryByRole('status')).toBeNull();
  });

  it.each([
    ['Title', 'field-title'],
    ['Steps to reproduce', 'field-steps'],
    ['Expected result', 'field-expected'],
    ['Actual result', 'field-actual'],
    ['Severity', 'field-severity-critical'],
  ])('the summary link for %s focuses its field', async (label, id) => {
    const { user } = renderPage();
    await user.click(screen.getByRole('button', { name: 'Create issue' }));

    const link = within(errorSummary()).getByRole('link', {
      name: new RegExp(`^${label}:`),
    });
    await user.click(link);

    expect(document.activeElement?.id).toBe(id);
  });

  it('updates errors as you type after the first submit', async () => {
    const { user } = renderPage();
    await user.click(screen.getByRole('button', { name: 'Create issue' }));

    await user.type(screen.getByLabelText('Title'), 'Save fails');

    expect(within(errorSummary()).getByRole('heading').textContent).toBe(
      'There are 4 problems with the report',
    );
    expect(
      screen.getByLabelText('Title').getAttribute('aria-invalid'),
    ).toBeNull();

    await user.clear(screen.getByLabelText('Title'));
    expect(within(errorSummary()).getAllByRole('link')).toHaveLength(5);

    await user.type(screen.getByLabelText('Title'), 'a'.repeat(121));
    expect(
      within(errorSummary()).getByRole('link', { name: /^Title:/ }).textContent,
    ).toBe('Title: Title must be 120 characters or fewer (now 121).');
  });

  it('shows the ready message when every field is valid', async () => {
    const { user } = renderPage();

    await user.type(screen.getByLabelText('Title'), 'Save fails');
    await user.type(screen.getByLabelText('Steps to reproduce'), 'Click Save');
    await user.type(screen.getByLabelText('Expected result'), 'Saved');
    await user.type(screen.getByLabelText('Actual result'), 'Nothing');
    await user.click(screen.getByLabelText('High'));
    await user.click(screen.getByRole('button', { name: 'Create issue' }));

    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByRole('status').textContent).toMatch(
      /The report is complete/,
    );
  });
});

describe('ReportPage: include toggles', () => {
  it('excludes and re-includes the screenshot', async () => {
    const { user, persist } = renderPage();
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
      expect(persist).toHaveBeenLastCalledWith(
        expect.objectContaining({ excluded: ['screenshot'] }),
      );
    });

    await user.click(toggle);
    expect(toggle).toHaveProperty('checked', true);
    expect(figure?.classList.contains('excluded')).toBe(false);
    expect(screen.queryByText('Not included')).toBeNull();
  });

  it('excludes a technical detail and keeps its value readable by name', async () => {
    const { user, persist } = renderPage();
    const pageUrl = screen.getByRole('checkbox', { name: 'Page URL' });

    expect(pageUrl.getAttribute('aria-describedby')).toBe('value-pageUrl');
    await user.click(pageUrl);

    expect(pageUrl.closest('li')?.classList.contains('excluded')).toBe(true);
    await waitFor(() => {
      expect(persist).toHaveBeenLastCalledWith(
        expect.objectContaining({ excluded: ['pageUrl'] }),
      );
    });
  });
});

describe('ReportPage: drafts', () => {
  it('restores a saved draft', () => {
    renderPage({
      draftId: ID,
      fields: {
        title: 'Saved title',
        steps: 'Saved steps',
        expected: 'Saved expected',
        actual: 'Saved actual',
        severity: 'medium',
      },
      excluded: ['screenshot', 'role'],
    });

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
  });

  it('saves the latest text after typing', async () => {
    const { user, persist } = renderPage();

    await user.type(screen.getByLabelText('Title'), 'Hi');

    await waitFor(() => {
      expect(persist).toHaveBeenCalled();
    });
    const saved = persist.mock.lastCall?.[0];
    expect(saved?.draftId).toBe(ID);
    expect(saved?.fields.title).toBe('Hi');
  });

  it('saves straight away when the tab is hidden', async () => {
    const { user, persist } = renderPage();
    await user.type(screen.getByLabelText('Title'), 'X');
    persist.mockClear();

    window.dispatchEvent(new Event('pagehide'));

    expect(persist).toHaveBeenCalledTimes(1);
  });

  it('shows a warning when saving fails', async () => {
    const persist = vi.fn(() => Promise.reject(new Error('quota')));
    const user = userEvent.setup();
    render(
      <ReportPage
        draft={testDraft()}
        initialForm={emptyDraftForm(ID)}
        persist={persist}
      />,
    );

    await user.type(screen.getByLabelText('Title'), 'X');

    expect((await screen.findByRole('alert')).textContent).toMatch(
      /could not be saved/,
    );
  });
});
