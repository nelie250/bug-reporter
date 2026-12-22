import { detailRows, type ExcludableKey } from '@/lib/detail-rows.ts';
import type { Draft } from '@/lib/draft.ts';

interface TechnicalDetailsProps {
  draft: Draft;
  excluded: readonly ExcludableKey[];
  onToggle: (key: ExcludableKey, included: boolean) => void;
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
    </>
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
