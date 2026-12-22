import { browser } from 'wxt/browser';

import {
  GetConsoleErrorsResponseSchema,
  RecordingResponseSchema,
  type GetConsoleErrorsRequest,
  type RecordingRequest,
} from '@/lib/console-entry.ts';
import { recordingView, type RecordingView } from '@/lib/recording.ts';

/** Reads everything the popup needs to show the recording state. */
export async function loadRecordingView(): Promise<RecordingView> {
  const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
  const [permissions, scripts, relayAnswered] = await Promise.all([
    browser.permissions.getAll(),
    browser.scripting.getRegisteredContentScripts(),
    typeof tab?.id === 'number' ? relayIsRunning(tab.id) : false,
  ]);
  return recordingView({
    url: tab?.url,
    grantedOrigins: permissions.origins ?? [],
    registeredIds: scripts.map((script) => script.id),
    relayAnswered,
  });
}

/** True when the relay answers in the tab, so recording runs on this page. */
async function relayIsRunning(tabId: number): Promise<boolean> {
  const request: GetConsoleErrorsRequest = { type: 'get-console-errors' };
  try {
    const reply: unknown = await browser.tabs.sendMessage(tabId, request, {
      frameId: 0,
    });
    return GetConsoleErrorsResponseSchema.safeParse(reply).success;
  } catch {
    return false;
  }
}

/**
 * Asks for access to the one site, then has the background register the
 * scripts. Must be called straight from the click: Chrome only shows the
 * permission prompt during a user gesture, so nothing is awaited before it.
 */
export async function turnOnRecording(pattern: string): Promise<void> {
  const granted = await browser.permissions.request({ origins: [pattern] });
  if (!granted) {
    throw new Error(
      'Access to this site was not allowed, so recording is off.',
    );
  }
  await sendRecordingRequest({ type: 'recording-enable', pattern });
}

/** Stops recording and removes the site access. */
export async function turnOffRecording(
  pattern: string,
): Promise<{ accessRemoved: boolean }> {
  const reply = await sendRecordingRequest({
    type: 'recording-disable',
    pattern,
  });
  return { accessRemoved: reply.accessRemoved ?? false };
}

async function sendRecordingRequest(
  request: RecordingRequest,
): Promise<{ accessRemoved?: boolean }> {
  let reply: unknown;
  try {
    reply = await browser.runtime.sendMessage(request);
  } catch {
    throw new Error('Could not reach Bug Reporter. Try again.');
  }
  const parsed = RecordingResponseSchema.safeParse(reply);
  if (!parsed.success) {
    throw new Error('Bug Reporter sent an unexpected reply.');
  }
  if (!parsed.data.ok) {
    throw new Error(parsed.data.error);
  }
  return parsed.data;
}

/** Calls `listener` whenever site access changes. Returns an unsubscribe. */
export function onAccessChanged(listener: () => void): () => void {
  browser.permissions.onAdded.addListener(listener);
  browser.permissions.onRemoved.addListener(listener);
  return () => {
    browser.permissions.onAdded.removeListener(listener);
    browser.permissions.onRemoved.removeListener(listener);
  };
}
