import type { TechnicalDetails } from './details.ts';

/** Every technical detail the tester can include or leave out. */
export const DETAIL_KEYS = [
  'pageUrl',
  'browser',
  'os',
  'viewport',
  'devicePixelRatio',
  'language',
  'selector',
  'tag',
  'role',
  'elementSize',
  'elementPosition',
  'capturedAt',
] as const;

export type DetailKey = (typeof DETAIL_KEYS)[number];

/** Everything that can be excluded from a report: details and screenshot. */
export const EXCLUDABLE_KEYS = [...DETAIL_KEYS, 'screenshot'] as const;

export type ExcludableKey = (typeof EXCLUDABLE_KEYS)[number];

export interface DetailRow {
  key: DetailKey;
  label: string;
  value: string;
}

/**
 * Turns technical details into label/value pairs for display. Values are
 * plain strings: the caller must render them as text, never as HTML.
 */
export function detailRows(details: TechnicalDetails): DetailRow[] {
  const { element } = details;
  const px = (value: number): string => `${Math.round(value)}`;

  return [
    { key: 'pageUrl', label: 'Page URL', value: details.pageUrl },
    { key: 'browser', label: 'Browser', value: details.browser },
    { key: 'os', label: 'Operating system', value: details.os },
    {
      key: 'viewport',
      label: 'Viewport',
      value: `${px(details.viewport.width)} × ${px(details.viewport.height)} CSS px`,
    },
    {
      key: 'devicePixelRatio',
      label: 'Pixel ratio',
      value: String(details.devicePixelRatio),
    },
    {
      key: 'language',
      label: 'Language',
      value: details.language || 'Unknown',
    },
    { key: 'selector', label: 'Selector', value: element.selector },
    { key: 'tag', label: 'Tag', value: element.tag },
    { key: 'role', label: 'Role', value: element.role ?? 'None' },
    {
      key: 'elementSize',
      label: 'Element size',
      value: `${px(element.rect.width)} × ${px(element.rect.height)} CSS px`,
    },
    {
      key: 'elementPosition',
      label: 'Element position',
      value: `${px(element.pagePosition.x)}, ${px(element.pagePosition.y)} in the page (${px(element.rect.x)}, ${px(element.rect.y)} in the viewport)`,
    },
    { key: 'capturedAt', label: 'Captured at', value: details.capturedAt },
  ];
}
