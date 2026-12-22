import type { TechnicalDetails } from './details.ts';

export interface DetailRow {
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
    { label: 'Page URL', value: details.pageUrl },
    { label: 'Browser', value: details.browser },
    { label: 'Operating system', value: details.os },
    {
      label: 'Viewport',
      value: `${px(details.viewport.width)} × ${px(details.viewport.height)} CSS px`,
    },
    { label: 'Pixel ratio', value: String(details.devicePixelRatio) },
    { label: 'Language', value: details.language || 'Unknown' },
    { label: 'Selector', value: element.selector },
    { label: 'Tag', value: element.tag },
    { label: 'Role', value: element.role ?? 'None' },
    {
      label: 'Element size',
      value: `${px(element.rect.width)} × ${px(element.rect.height)} CSS px`,
    },
    {
      label: 'Element position',
      value: `${px(element.pagePosition.x)}, ${px(element.pagePosition.y)} in the page (${px(element.rect.x)}, ${px(element.rect.y)} in the viewport)`,
    },
    { label: 'Captured at', value: details.capturedAt },
  ];
}
