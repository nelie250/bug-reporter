import {
  FIELD_LABELS,
  SEVERITIES,
  SEVERITY_LABELS,
  type FieldErrors,
  type FieldName,
  type ReportFields,
} from '@/lib/report-form.ts';

/** The id of the control that an error link should move focus to. */
export function fieldInputId(name: FieldName): string {
  return name === 'severity'
    ? `field-severity-${SEVERITIES[0]}`
    : `field-${name}`;
}

const HINTS: Partial<Record<FieldName, string>> = {
  repo: 'For example octo-org/shop. Bug Reporter remembers it for this site.',
  steps: 'One step per line, starting from the page you were on.',
};

interface ReportFormProps {
  fields: ReportFields;
  errors: FieldErrors;
  onChange: <K extends FieldName>(name: K, value: ReportFields[K]) => void;
}

/** The fields the tester fills in. All page text is rendered as text. */
export function ReportForm({ fields, errors, onChange }: ReportFormProps) {
  return (
    <div className="fields">
      <TextField
        name="repo"
        value={fields.repo}
        error={errors.repo}
        onChange={(value) => onChange('repo', value)}
      />
      <TextField
        name="title"
        value={fields.title}
        error={errors.title}
        onChange={(value) => onChange('title', value)}
      />
      {(['steps', 'expected', 'actual'] as const).map((name) => (
        <TextField
          key={name}
          name={name}
          multiline
          value={fields[name]}
          error={errors[name]}
          onChange={(value) => onChange(name, value)}
        />
      ))}
      <SeverityField
        value={fields.severity}
        error={errors.severity}
        onChange={(value) => onChange('severity', value)}
      />
    </div>
  );
}

interface TextFieldProps {
  name: Exclude<FieldName, 'severity'>;
  value: string;
  error: string | undefined;
  multiline?: boolean;
  onChange: (value: string) => void;
}

function TextField({
  name,
  value,
  error,
  multiline = false,
  onChange,
}: TextFieldProps) {
  const id = fieldInputId(name);
  const hint = HINTS[name];
  const hintId = `hint-${name}`;
  const errorId = `error-${name}`;
  const describedBy =
    [hint ? hintId : null, error ? errorId : null].filter(Boolean).join(' ') ||
    undefined;

  const common = {
    id,
    name,
    value,
    required: true,
    'aria-invalid': error ? true : undefined,
    'aria-describedby': describedBy,
  };

  return (
    <div className={error ? 'field has-error' : 'field'}>
      <label htmlFor={id}>{FIELD_LABELS[name]}</label>
      {hint && (
        <p id={hintId} className="hint">
          {hint}
        </p>
      )}
      {error && (
        <p id={errorId} className="error-text">
          {error}
        </p>
      )}
      {multiline ? (
        <textarea
          {...common}
          rows={5}
          onChange={(event) => onChange(event.target.value)}
        />
      ) : (
        <input
          {...common}
          type="text"
          autoComplete="off"
          spellCheck={name === 'repo' ? false : undefined}
          onChange={(event) => onChange(event.target.value)}
        />
      )}
    </div>
  );
}

interface SeverityFieldProps {
  value: ReportFields['severity'];
  error: string | undefined;
  onChange: (value: ReportFields['severity']) => void;
}

function SeverityField({ value, error, onChange }: SeverityFieldProps) {
  const errorId = 'error-severity';

  return (
    <fieldset
      className={error ? 'field has-error' : 'field'}
      aria-describedby={error ? errorId : undefined}
    >
      <legend>{FIELD_LABELS.severity}</legend>
      {error && (
        <p id={errorId} className="error-text">
          {error}
        </p>
      )}
      <div className="radios">
        {SEVERITIES.map((severity) => {
          const id = `field-severity-${severity}`;
          return (
            <div key={severity} className="radio">
              <input
                id={id}
                type="radio"
                name="severity"
                value={severity}
                required
                checked={value === severity}
                aria-invalid={error ? true : undefined}
                onChange={() => onChange(severity)}
              />
              <label htmlFor={id}>{SEVERITY_LABELS[severity]}</label>
            </div>
          );
        })}
      </div>
    </fieldset>
  );
}
