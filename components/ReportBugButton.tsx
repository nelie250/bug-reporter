interface ReportBugButtonProps {
  disabled?: boolean;
  onReport: () => void;
}

export function ReportBugButton({
  disabled = false,
  onReport,
}: ReportBugButtonProps) {
  return (
    <button type="button" disabled={disabled} onClick={onReport}>
      Report a bug
    </button>
  );
}
