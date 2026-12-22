import type { RecordingView } from '@/lib/recording.ts';

export const BROAD_ACCESS_NOTICE =
  'Site access is set to all sites; recording still only runs on sites you turn on here.';

interface RecordingPanelProps {
  /** Null while the popup is still checking. */
  view: RecordingView | null;
  busy: boolean;
  notice: string | null;
  error: string | null;
  onTurnOn: () => void;
  onTurnOff: () => void;
}

/**
 * Console recording for the current site. The host comes from the tab's
 * address, so it is only ever rendered as text.
 */
export function RecordingPanel({
  view,
  busy,
  notice,
  error,
  onTurnOn,
  onTurnOff,
}: RecordingPanelProps) {
  return (
    <section className="recording" aria-labelledby="recording-heading">
      <h2 id="recording-heading">Console errors</h2>
      <Body view={view} busy={busy} onTurnOn={onTurnOn} onTurnOff={onTurnOff} />
      {view?.broadAccess && <p className="note">{BROAD_ACCESS_NOTICE}</p>}
      {notice && (
        <p className="note" role="status">
          {notice}
        </p>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}

function Body({
  view,
  busy,
  onTurnOn,
  onTurnOff,
}: Pick<RecordingPanelProps, 'view' | 'busy' | 'onTurnOn' | 'onTurnOff'>) {
  if (view === null) {
    return <p className="note">Checking…</p>;
  }

  const { state } = view;
  switch (state.state) {
    case 'unavailable':
      return <p className="note">{state.reason}</p>;

    case 'off':
      return (
        <>
          <p>
            Recording is off for <strong>{state.host}</strong>.
          </p>
          <button type="button" disabled={busy} onClick={onTurnOn}>
            Record console errors on this site
          </button>
          <p className="note">
            Chrome asks you to allow access to this site. Bug Reporter keeps the
            page’s latest 20 errors, with secrets and email addresses hidden,
            and adds them only to reports you create.
          </p>
        </>
      );

    case 'needs-reload':
    case 'on':
      return (
        <>
          <p role="status">
            {state.state === 'on' ? (
              <>
                Recording console errors on <strong>{state.host}</strong>.
              </>
            ) : (
              <>
                Recording is on for <strong>{state.host}</strong>. Reload the
                page to start recording.
              </>
            )}
          </p>
          <button
            type="button"
            className="secondary"
            disabled={busy}
            onClick={onTurnOff}
          >
            Turn off recording
          </button>
        </>
      );
  }
}
