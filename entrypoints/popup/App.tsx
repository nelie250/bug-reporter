import { useState } from 'react';

import { ReportBugButton } from '@/components/ReportBugButton.tsx';

import { startPickerInActiveTab } from './start-picker.ts';

function App() {
  const [error, setError] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);

  const handleReportBug = async (): Promise<void> => {
    setError(null);
    setStarting(true);

    try {
      await startPickerInActiveTab();
      window.close();
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : 'Could not start the picker on this page.',
      );
      setStarting(false);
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
    </main>
  );
}

export default App;
