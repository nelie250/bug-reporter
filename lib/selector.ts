export function buildUniqueSelector(element: Element): string | null {
  const doc = element.ownerDocument;

  if (!element.isConnected || !doc) {
    return null;
  }

  if (element === doc.documentElement) {
    return 'html';
  }

  if (element === doc.body) {
    return 'body';
  }

  const idSelector = uniqueIdSelector(element, doc);
  if (idSelector) {
    return idSelector;
  }

  const candidate = buildPath(element, doc, true);
  if (isUniqueFor(candidate, element, doc)) {
    return candidate;
  }

  const absolute = buildPath(element, doc, false);
  if (isUniqueFor(absolute, element, doc)) {
    return absolute;
  }

  return null;
}

function uniqueIdSelector(element: Element, doc: Document): string | null {
  const id = element.getAttribute('id');
  if (!id) {
    return null;
  }

  const candidate = `#${CSS.escape(id)}`;
  return isUniqueFor(candidate, element, doc) ? candidate : null;
}

function buildPath(
  element: Element,
  doc: Document,
  anchorOnId: boolean,
): string {
  const segments: string[] = [];
  let current: Element | null = element;

  while (current) {
    if (anchorOnId && current !== element) {
      const anchor = uniqueIdSelector(current, doc);
      if (anchor) {
        segments.unshift(anchor);
        return segments.join(' > ');
      }
    }

    segments.unshift(segmentFor(current));

    if (current === doc.body || current === doc.documentElement) {
      break;
    }

    current = current.parentElement;
  }

  return segments.join(' > ');
}

function segmentFor(element: Element): string {
  const tag = CSS.escape(element.localName);
  const parent = element.parentElement;

  if (!parent) {
    return tag;
  }

  const siblings = Array.from(parent.children).filter(
    (sibling) => sibling.localName === element.localName,
  );

  if (siblings.length <= 1) {
    return tag;
  }

  const index = siblings.indexOf(element) + 1;
  return `${tag}:nth-of-type(${index})`;
}

function isUniqueFor(
  selector: string,
  element: Element,
  doc: Document,
): boolean {
  try {
    const matches = doc.querySelectorAll(selector);
    return matches.length === 1 && matches[0] === element;
  } catch {
    return false;
  }
}
