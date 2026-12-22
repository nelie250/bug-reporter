export type RestrictionKind =
  'browser-page' | 'new-tab' | 'web-store' | 'pdf' | 'extension-page' | 'file';

export interface Restriction {
  kind: RestrictionKind;
  message: string;
}

/** Chrome's built-in PDF viewer is an extension with this fixed id. */
export const PDF_VIEWER_EXTENSION_ID = 'mhjfbmdgcfjbbpaeojofohoefgiehjai';

const MESSAGES: Record<RestrictionKind, string> = {
  'browser-page':
    'Chrome does not let extensions run on its own pages (such as chrome:// settings). Open the website you want to report on.',
  'new-tab':
    'Chrome does not let extensions run on the New Tab page. Open the website you want to report on.',
  'web-store':
    'Chrome does not let extensions run on the Chrome Web Store. Open the website you want to report on.',
  pdf: "Bug Reporter can't pick elements inside Chrome's PDF viewer.",
  'extension-page':
    "Chrome does not let extensions run on other extensions' pages.",
  file: 'To report on local files, open chrome://extensions, click Details under Bug Reporter and turn on "Allow access to file URLs".',
};

const BROWSER_PROTOCOLS = new Set([
  'chrome:',
  'chrome-untrusted:',
  'devtools:',
  'edge:',
  'about:',
  'view-source:',
]);

const NEW_TAB_URLS = [
  'chrome://newtab',
  'chrome://new-tab-page',
  'chrome-search://local-ntp',
  'https://www.google.com/_/chrome/newtab',
];

export interface RestrictionOptions {
  /** Whether the tester allowed this extension to access file:// URLs. */
  fileAccessAllowed?: boolean;
}

/**
 * Returns why Chrome will not let the extension run on `rawUrl`, or null when
 * the page should be allowed. Unknown or missing URLs return null: the
 * injection itself then decides, and its error is mapped by
 * `describeChromeError`.
 */
export function getRestriction(
  rawUrl: string | undefined,
  options: RestrictionOptions = {},
): Restriction | null {
  if (!rawUrl) {
    return null;
  }

  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    return null;
  }

  const kind = classify(url, rawUrl, options);
  return kind ? { kind, message: MESSAGES[kind] } : null;
}

function classify(
  url: URL,
  rawUrl: string,
  options: RestrictionOptions,
): RestrictionKind | null {
  const lower = rawUrl.toLowerCase();

  if (NEW_TAB_URLS.some((prefix) => lower.startsWith(prefix))) {
    return 'new-tab';
  }

  if (url.protocol === 'chrome-search:') {
    return 'new-tab';
  }

  if (BROWSER_PROTOCOLS.has(url.protocol)) {
    return 'browser-page';
  }

  if (url.protocol === 'chrome-extension:') {
    return url.hostname === PDF_VIEWER_EXTENSION_ID ? 'pdf' : 'extension-page';
  }

  const host = url.hostname.toLowerCase();
  if (
    host === 'chromewebstore.google.com' ||
    (host === 'chrome.google.com' &&
      (url.pathname === '/webstore' || url.pathname.startsWith('/webstore/')))
  ) {
    return 'web-store';
  }

  if (url.pathname.toLowerCase().endsWith('.pdf')) {
    return 'pdf';
  }

  if (url.protocol === 'file:' && options.fileAccessAllowed !== true) {
    return 'file';
  }

  return null;
}

export type ChromeErrorKind =
  | 'rate-limit'
  | 'permission-lost'
  | 'restricted'
  | 'tab-closed'
  | 'error-page'
  | 'unknown';

export interface ChromeErrorDescription {
  kind: ChromeErrorKind;
  message: string;
}

export type ChromeAction = 'start' | 'capture';

const ACTION_TEXT: Record<ChromeAction, string> = {
  start: 'start the picker on this page',
  capture: 'take the screenshot',
};

/**
 * Turns an error from `scripting.executeScript` or `tabs.captureVisibleTab`
 * into a message a tester can act on.
 */
export function describeChromeError(
  error: unknown,
  action: ChromeAction,
): ChromeErrorDescription {
  const raw = errorText(error);

  if (/MAX_CAPTURE_VISIBLE_TAB_CALLS_PER_SECOND/i.test(raw)) {
    return {
      kind: 'rate-limit',
      message:
        'Chrome allows only two screenshots per second. Wait a moment and pick the element again.',
    };
  }

  if (/No tab with id|tab was closed|No current window/i.test(raw)) {
    return {
      kind: 'tab-closed',
      message: 'The tab was closed before Bug Reporter could finish.',
    };
  }

  if (/showing error page/i.test(raw)) {
    return {
      kind: 'error-page',
      message: 'This tab is showing an error page. Reload it, then try again.',
    };
  }

  if (
    /Cannot access a chrome(-extension)?:\/\/ URL|extensions gallery cannot be scripted|Cannot access contents of url "(chrome|about|devtools|edge|view-source)/i.test(
      raw,
    )
  ) {
    return {
      kind: 'restricted',
      message: 'Chrome does not let extensions run on this page.',
    };
  }

  if (
    /activeTab|<all_urls>|Cannot access contents of|Missing host permission|permission/i.test(
      raw,
    )
  ) {
    return {
      kind: 'permission-lost',
      message:
        'Bug Reporter no longer has access to this tab, probably because the page changed. Open Bug Reporter again and click "Report a bug".',
    };
  }

  const detail = raw ? ` Chrome said: ${truncate(raw, 200)}` : '';
  return {
    kind: 'unknown',
    message: `Could not ${ACTION_TEXT[action]}.${detail}`,
  };
}

function errorText(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }

  if (typeof error === 'string') {
    return error;
  }

  return '';
}

function truncate(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}
