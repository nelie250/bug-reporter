import { useCallback, useEffect, useState } from 'react';

import { RecordingPanel } from '@/components/RecordingPanel.tsx';
import { ReportBugButton } from '@/components/ReportBugButton.tsx';
import type { RecordingView } from '@/lib/recording.ts';

import {
  loadRecordingView,
  onAccessChanged,
  turnOffRecording,
  turnOnRecording,
} from './recording.ts';
import { startPickerInActiveTab } from './start-picker.ts';

const ACCESS_KEPT =
  'Recording is off. Chrome kept access to this site because site access is set to all sites; you can change that in chrome://extensions.';

const READ_FAILED = 'Could not read the console recording state.';

function messageOf(caught: unknown, fallback: string): string {
  return caught instanceof Error && caught.message ? caught.message : fallback;
}

function App() {
  const [error, setError] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);

  const [recording, setRecording] = useState<RecordingView | null>(null);
  const [recordingBusy, setRecordingBusy] = useState(false);
  const [recordingNotice, setRecordingNotice] = useState<string | null>(null);
  const [recordingError, setRecordingError] = useState<string | null>(null);

  const refresh = useCallback(async (): Promise<void> => {
    try {
      setRecording(await loadRecordingView());
    } catch (caught) {
      setRecordingError(messageOf(caught, READ_FAILED));
    }
  }, []);

  useEffect(() => {
    let active = true;
    const load = (): void => {
      loadRecordingView().then(
        (view) => {
          if (active) {
            setRecording(view);
          }
        },
        (caught: unknown) => {
          if (active) {
            setRecordingError(messageOf(caught, READ_FAILED));
          }
        },
      );
    };
    load();
    // Access removed in chrome://extensions while the popup is open.
    const stop = onAccessChanged(load);
    return () => {
      active = false;
      stop();
    };
  }, []);

  const handleReportBug = async (): Promise<void> => {
    setError(null);
    setStarting(true);

    try {
      await startPickerInActiveTab();
      window.close();
    } catch (caught) {
      setError(messageOf(caught, 'Could not start the picker on this page.'));
      setStarting(false);
    }
  };

  const changeRecording = async (turnOn: boolean): Promise<void> => {
    const pattern = recording?.pattern;
    if (!pattern) {
      return;
    }
    // Started before any state update or await, so the permission prompt
    // still counts as coming from the click.
    const change = turnOn
      ? turnOnRecording(pattern).then(() => null)
      : turnOffRecording(pattern).then((result) =>
          result.accessRemoved ? null : ACCESS_KEPT,
        );

    setRecordingBusy(true);
    setRecordingError(null);
    setRecordingNotice(null);
    try {
      setRecordingNotice(await change);
    } catch (caught) {
      setRecordingError(
        messageOf(caught, 'Could not change console recording.'),
      );
    } finally {
      await refresh();
      setRecordingBusy(false);
    }
  };

  return (
    <main className="popup">
      <h1>Bug Reporter</h1>
      <ReportBugButton
        disabled={starting}
        onReport={() => {
          void handleReportBug();
        }}
      />
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <RecordingPanel
        view={recording}
        busy={recordingBusy}
        notice={recordingNotice}
        error={recordingError}
        onTurnOn={() => {
          void changeRecording(true);
        }}
        onTurnOff={() => {
          void changeRecording(false);
        }}
      />
    </main>
  );
}

export default App;
