/**
 * The parts of `runtime.MessageSender` this extension relies on. Kept as a
 * plain shape so the check can be unit tested without the browser.
 */
export interface SenderLike {
  id?: string;
  url?: string;
  frameId?: number;
  tab?: {
    id?: number;
    windowId?: number;
    index?: number;
  };
}

export interface TrustedSender {
  tabId: number;
  windowId: number;
  tabIndex: number;
  url: string;
}

export type SenderCheck =
  { ok: true; sender: TrustedSender } | { ok: false; error: string };

/**
 * Accepts only messages from this extension's own content script, running in
 * the top-level frame of a tab. Everything else is rejected.
 */
export function checkSender(
  sender: SenderLike,
  extensionId: string,
): SenderCheck {
  if (!extensionId || sender.id !== extensionId) {
    return { ok: false, error: 'Message came from an unknown sender.' };
  }

  const tab = sender.tab;
  if (
    !tab ||
    typeof tab.id !== 'number' ||
    tab.id < 0 ||
    typeof tab.windowId !== 'number' ||
    typeof tab.index !== 'number'
  ) {
    return { ok: false, error: 'Message did not come from a browser tab.' };
  }

  if (sender.frameId !== 0) {
    return {
      ok: false,
      error: 'Only the top-level page can be reported, not a frame inside it.',
    };
  }

  if (typeof sender.url !== 'string' || sender.url === '') {
    return { ok: false, error: 'Message did not include the page address.' };
  }

  return {
    ok: true,
    sender: {
      tabId: tab.id,
      windowId: tab.windowId,
      tabIndex: tab.index,
      url: sender.url,
    },
  };
}
