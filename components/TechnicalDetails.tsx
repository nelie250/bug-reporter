import { CONSOLE_KIND_LABELS } from '@/lib/console-entry.ts';
import { detailRows, type ExcludableKey } from '@/lib/detail-rows.ts';
import type { Draft } from '@/lib/draft.ts';
import { consoleErrorText } from '@/lib/issue-markdown.ts';

interface TechnicalDetailsProps {
  draft: Draft;
  excluded: readonly ExcludableKey[];
  onToggle: (key: ExcludableKey, included: boolean) => void;
  /** Positions of console errors left out of the report. */
  excludedConsole: readonly number[];
  onToggleConsole: (index: number, included: boolean) => void;
}

/**
 * The screenshot and the technical details, each with an "Include" checkbox.
 * Values come from the page, so they are only ever rendered as text, and the
 * screenshot only through img src.
 */
export function TechnicalDetails({
  draft,
  excluded,
  onToggle,
  excludedConsole,
  onToggleConsole,
}: TechnicalDetailsProps) {
  const screenshotIncluded = !excluded.includes('screenshot');

  return (
    <>
      <section className="screenshot" aria-labelledby="screenshot-heading">
        <h2 id="screenshot-heading">Screenshot</h2>
        <p className="note">
          Check the screenshot before sharing it: it may show private data.
        </p>
        <IncludeToggle
          id="include-screenshot"
          label="Include the screenshot in the report"
          included={screenshotIncluded}
          onChange={(included) => onToggle('screenshot', included)}
        />
        {draft.mark === null && (
          <p className="note warning">
            The element was outside the visible area, so it is not marked.
          </p>
        )}
        <figure className={screenshotIncluded ? undefined : 'excluded'}>
          <img
            src={draft.screenshot}
            width={draft.image.width}
            height={draft.image.height}
            alt="Screenshot of the visible page with the selected element outlined in red"
          />
        </figure>
      </section>

      <section className="details" aria-labelledby="details-heading">
        <h2 id="details-heading">Technical details</h2>
        <p className="note">Untick anything you do not want to share.</p>
        <ul className="detail-list">
          {detailRows(draft.details).map((row) => {
            const included = !excluded.includes(row.key);
            const valueId = `value-${row.key}`;
            return (
              <li key={row.key} className={included ? undefined : 'excluded'}>
                <IncludeToggle
                  id={`include-${row.key}`}
                  label={row.label}
                  included={included}
                  describedBy={valueId}
                  onChange={(next) => onToggle(row.key, next)}
                />
                <span id={valueId} className="value">
                  {row.value}
                </span>
              </li>
            );
          })}
        </ul>
      </section>

      <ConsoleErrors
        draft={draft}
        excludedConsole={excludedConsole}
        onToggleConsole={onToggleConsole}
      />
    </>
  );
}

/**
 * The page's recorded errors. Their text came from the page, so it is shown
 * only as text inside <pre>, never as HTML.
 */
function ConsoleErrors({
  draft,
  excludedConsole,
  onToggleConsole,
}: Pick<
  TechnicalDetailsProps,
  'draft' | 'excludedConsole' | 'onToggleConsole'
>) {
  const { consoleRecording, consoleErrors } = draft.details;
  const heading =
    consoleRecording === 'on'
      ? `Console errors (${consoleErrors.length})`
      : 'Console errors';

  return (
    <section className="console" aria-labelledby="console-heading">
      <h2 id="console-heading">{heading}</h2>
      {consoleRecording === 'off' ? (
        <p className="note">
          Console recording was off for this page, so no errors are included. To
          record them next time, turn on recording in the Bug Reporter popup and
          reload the page.
        </p>
      ) : consoleErrors.length === 0 ? (
        <p className="note">No console errors were recorded on this page.</p>
      ) : (
        <>
          <p className="note">
            Secrets and email addresses were hidden, but check each error before
            sharing it: it may still show private data. Untick any you do not
            want to share.
          </p>
          <ol className="console-list">
            {consoleErrors.map((entry, index) => {
              const included = !excludedConsole.includes(index);
              const textId = `console-text-${index}`;
              const times = entry.count > 1 ? ` (${entry.count} times)` : '';
              return (
                <li
                  // The list never changes order after capture.
                  key={index}
                  className={included ? undefined : 'excluded'}
                >
                  <IncludeToggle
                    id={`include-console-${index}`}
                    label={`Error ${index + 1}: ${CONSOLE_KIND_LABELS[entry.kind]}${times}`}
                    included={included}
                    describedBy={textId}
                    onChange={(next) => onToggleConsole(index, next)}
                  />
                  <pre id={textId} className="value">
                    {consoleErrorText(entry)}
                  </pre>
                </li>
              );
            })}
          </ol>
        </>
      )}
    </section>
  );
}

interface IncludeToggleProps {
  id: string;
  label: string;
  included: boolean;
  describedBy?: string;
  onChange: (included: boolean) => void;
}

function IncludeToggle({
  id,
  label,
  included,
  describedBy,
  onChange,
}: IncludeToggleProps) {
  return (
    <span className="include">
      <input
        id={id}
        type="checkbox"
        checked={included}
        aria-describedby={describedBy}
        onChange={(event) => onChange(event.target.checked)}
      />
      <label htmlFor={id}>{label}</label>
      {!included && <span className="badge">Not included</span>}
    </span>
  );
}
