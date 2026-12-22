// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { RecordingView } from '@/lib/recording.ts';

import { BROAD_ACCESS_NOTICE, RecordingPanel } from './RecordingPanel.tsx';

afterEach(cleanup);

const PATTERN = 'https://shop.example/*';

function view(
  state: RecordingView['state'],
  broadAccess = false,
): RecordingView {
  return { state, pattern: PATTERN, broadAccess };
}

function renderPanel(
  props: Partial<Parameters<typeof RecordingPanel>[0]> = {},
) {
  const onTurnOn = vi.fn();
  const onTurnOff = vi.fn();
  render(
    <RecordingPanel
      view={view({ state: 'off', host: 'shop.example' })}
      busy={false}
      notice={null}
      error={null}
      onTurnOn={onTurnOn}
      onTurnOff={onTurnOff}
      {...props}
    />,
  );
  return { onTurnOn, onTurnOff };
}

describe('RecordingPanel', () => {
  it('shows "Checking…" until the state is known', () => {
    renderPanel({ view: null });
    expect(screen.getByText('Checking…')).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('offers to turn recording on when it is off', async () => {
    const { onTurnOn } = renderPanel();
    expect(screen.getByText(/Recording is off for/).textContent).toBe(
      'Recording is off for shop.example.',
    );
    await userEvent.click(
      screen.getByRole('button', {
        name: 'Record console errors on this site',
      }),
    );
    expect(onTurnOn).toHaveBeenCalledTimes(1);
  });

  it('asks for a reload when the page started before recording', async () => {
    const { onTurnOff } = renderPanel({
      view: view({ state: 'needs-reload', host: 'shop.example' }),
    });
    expect(screen.getByRole('status').textContent).toBe(
      'Recording is on for shop.example. Reload the page to start recording.',
    );
    await userEvent.click(
      screen.getByRole('button', { name: 'Turn off recording' }),
    );
    expect(onTurnOff).toHaveBeenCalledTimes(1);
  });

  it('says when recording is running', () => {
    renderPanel({ view: view({ state: 'on', host: 'shop.example' }) });
    expect(screen.getByRole('status').textContent).toBe(
      'Recording console errors on shop.example.',
    );
    expect(
      screen.getByRole('button', { name: 'Turn off recording' }),
    ).toBeTruthy();
  });

  it('explains why recording is unavailable, with no button', () => {
    renderPanel({
      view: {
        state: { state: 'unavailable', reason: 'Open a website first.' },
        pattern: null,
        broadAccess: false,
      },
    });
    expect(screen.getByText('Open a website first.')).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('shows the notice when site access is set to all sites', () => {
    renderPanel({ view: view({ state: 'off', host: 'shop.example' }, true) });
    expect(screen.getByText(BROAD_ACCESS_NOTICE)).toBeTruthy();
  });

  it('does not show the notice for single-site access', () => {
    renderPanel();
    expect(screen.queryByText(BROAD_ACCESS_NOTICE)).toBeNull();
  });

  it('disables the button while busy', () => {
    renderPanel({ busy: true });
    expect(
      screen
        .getByRole('button', { name: 'Record console errors on this site' })
        .hasAttribute('disabled'),
    ).toBe(true);
  });

  it('announces errors and notices', () => {
    renderPanel({
      error: 'Access was not allowed.',
      notice: 'Recording is off.',
    });
    expect(screen.getByRole('alert').textContent).toBe(
      'Access was not allowed.',
    );
    expect(screen.getByRole('status').textContent).toBe('Recording is off.');
  });

  it('shows a hostile host name as text', () => {
    renderPanel({
      view: view({ state: 'on', host: '<img src=x onerror=alert(1)>' }),
    });
    expect(document.querySelector('img')).toBeNull();
    expect(screen.getByRole('status').textContent).toContain(
      '<img src=x onerror=alert(1)>',
    );
  });
});
