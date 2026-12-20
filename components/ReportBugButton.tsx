export function ReportBugButton() {
  const handleReportBug = (): void => {
    console.log('Report a bug clicked');
  };

  return (
    <button type="button" onClick={handleReportBug}>
      Report a bug
    </button>
  );
}
