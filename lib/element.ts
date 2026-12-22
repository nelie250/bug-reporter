import {
  ElementPickedMessageSchema,
  MAX_URL_LENGTH,
  type ElementPickedMessage,
} from './messages.ts';
import { buildUniqueSelector } from './selector.ts';

const IMPLICIT_ROLES: Record<string, string> = {
  article: 'article',
  button: 'button',
  dialog: 'dialog',
  h1: 'heading',
  h2: 'heading',
  h3: 'heading',
  h4: 'heading',
  h5: 'heading',
  h6: 'heading',
  hr: 'separator',
  img: 'img',
  li: 'listitem',
  main: 'main',
  nav: 'navigation',
  ol: 'list',
  option: 'option',
  progress: 'progressbar',
  select: 'combobox',
  table: 'table',
  td: 'cell',
  textarea: 'textbox',
  th: 'columnheader',
  tr: 'row',
  ul: 'list',
};

const INPUT_ROLES: Record<string, string> = {
  button: 'button',
  checkbox: 'checkbox',
  email: 'textbox',
  image: 'button',
  number: 'spinbutton',
  radio: 'radio',
  range: 'slider',
  reset: 'button',
  search: 'searchbox',
  submit: 'button',
  tel: 'textbox',
  text: 'textbox',
  url: 'textbox',
};

/**
 * Ancestors that stop <header> and <footer> from being page landmarks
 * (HTML-AAM): sectioning content, <main>, and elements with matching roles.
 */
const HEADER_FOOTER_SCOPE = {
  tags: ['article', 'aside', 'main', 'nav', 'section'],
  roles: ['article', 'complementary', 'main', 'navigation', 'region'],
};

/** Ancestors that make an <aside> need a name to be complementary. */
const ASIDE_SCOPE = {
  tags: ['article', 'aside', 'nav', 'section'],
  roles: ['article', 'complementary', 'navigation', 'region'],
};

/**
 * Returns the element's ARIA role: the first token of an explicit `role`
 * attribute, otherwise its implicit role per HTML-AAM, otherwise null.
 * `null` also stands for the generic role (as for <div>). Never reads input
 * values.
 */
export function getElementRole(element: Element): string | null {
  const explicit = explicitRole(element);
  if (explicit) {
    return explicit.slice(0, 64);
  }

  const tag = element.localName;

  if (tag === 'a' || tag === 'area') {
    return element.hasAttribute('href') ? 'link' : null;
  }

  if (tag === 'input') {
    const type = (element.getAttribute('type') ?? 'text').toLowerCase();
    return INPUT_ROLES[type] ?? null;
  }

  // Roles that depend on a name or on where the element sits (HTML-AAM).
  // When the condition fails the role is generic, reported as null.
  switch (tag) {
    case 'section':
      return hasAccessibleName(element) ? 'region' : null;
    case 'form':
      return hasAccessibleName(element) ? 'form' : null;
    case 'header':
      return hasScopingAncestor(element, HEADER_FOOTER_SCOPE) ? null : 'banner';
    case 'footer':
      return hasScopingAncestor(element, HEADER_FOOTER_SCOPE)
        ? null
        : 'contentinfo';
    case 'aside':
      return !hasScopingAncestor(element, ASIDE_SCOPE) ||
        hasAccessibleName(element)
        ? 'complementary'
        : null;
    default:
      return IMPLICIT_ROLES[tag] ?? null;
  }
}

function explicitRole(element: Element): string | undefined {
  return element.getAttribute('role')?.trim().split(/\s+/)[0] || undefined;
}

/**
 * True when an ancestor (within the same DOM tree) has one of the given tags
 * or explicit roles.
 */
function hasScopingAncestor(
  element: Element,
  scope: { tags: string[]; roles: string[] },
): boolean {
  for (
    let ancestor = element.parentElement;
    ancestor;
    ancestor = ancestor.parentElement
  ) {
    const role = explicitRole(ancestor);
    if (
      scope.tags.includes(ancestor.localName) ||
      (role !== undefined && scope.roles.includes(role))
    ) {
      return true;
    }
  }
  return false;
}

/**
 * True when the element is named by `aria-labelledby` (pointing at an element
 * with text or an `aria-label`), by `aria-label`, or by `title`. Only checks
 * whether a name exists; the name itself is never collected.
 */
export function hasAccessibleName(element: Element): boolean {
  const labelledBy = element.getAttribute('aria-labelledby')?.trim();
  if (labelledBy) {
    const root = element.getRootNode();
    if (root instanceof Document || root instanceof ShadowRoot) {
      const named = labelledBy
        .split(/\s+/)
        .map((id) => root.getElementById(id))
        .some(
          (label) =>
            label !== null &&
            ((label.textContent ?? '').trim() !== '' ||
              (label.getAttribute('aria-label') ?? '').trim() !== ''),
        );
      if (named) {
        return true;
      }
    }
  }

  return (
    (element.getAttribute('aria-label') ?? '').trim() !== '' ||
    (element.getAttribute('title') ?? '').trim() !== ''
  );
}

export type BuildMessageResult =
  { ok: true; message: ElementPickedMessage } | { ok: false; error: string };

/**
 * Measures the picked element and the page right now and builds the message
 * for the background. Call it after the overlay is gone, just before sending,
 * so the rectangle matches what the screenshot will show.
 */
export function buildElementPickedMessage(
  element: Element,
  win: Window,
): BuildMessageResult {
  if (!element.isConnected) {
    return {
      ok: false,
      error:
        'The selected element was removed from the page before the screenshot. Try again.',
    };
  }

  const selector = buildUniqueSelector(element);
  if (!selector) {
    return {
      ok: false,
      error: 'Unable to create a selector for this element.',
    };
  }

  const rect = element.getBoundingClientRect();
  const candidate: unknown = {
    type: 'element-picked',
    element: {
      selector,
      tag: element.localName.slice(0, 64),
      role: getElementRole(element),
      rect: {
        x: rect.left,
        y: rect.top,
        width: rect.width,
        height: rect.height,
      },
      scroll: { x: win.scrollX, y: win.scrollY },
    },
    page: {
      url: win.location.href.slice(0, MAX_URL_LENGTH),
      viewport: { width: win.innerWidth, height: win.innerHeight },
      devicePixelRatio: win.devicePixelRatio,
      language: win.navigator.language.slice(0, 35),
    },
  };

  const parsed = ElementPickedMessageSchema.safeParse(candidate);
  if (!parsed.success) {
    return {
      ok: false,
      error: 'Could not measure this element. Try another one.',
    };
  }

  return { ok: true, message: parsed.data };
}
