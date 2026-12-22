import { z } from 'zod/mini';

import { TechnicalDetailsSchema } from './details.ts';
import { RectSchema } from './messages.ts';

/**
 * `storage.session` allows 10 MB in total, measured as estimated memory use.
 * Data URLs are plain ASCII, so one character is about one byte. Keep the
 * screenshot well below the quota to leave room for the details and overhead.
 */
export const STORAGE_SESSION_QUOTA_BYTES = 10 * 1024 * 1024;
export const MAX_SCREENSHOT_CHARS = 8 * 1024 * 1024;

export const DRAFT_STORAGE_KEY = 'draft';
/** The tester's form text and choices, saved separately as they type. */
export const DRAFT_FORM_STORAGE_KEY = 'draftForm';

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const SCREENSHOT_PATTERN = /^data:image\/(png|jpeg);base64,[A-Za-z0-9+/]+=*$/;

export const DraftIdSchema = z.string().check(z.regex(UUID_PATTERN));

export const DraftSchema = z.strictObject({
  id: DraftIdSchema,
  createdAt: z.number().check(z.nonnegative()),
  screenshot: z
    .string()
    .check(z.maxLength(MAX_SCREENSHOT_CHARS), z.regex(SCREENSHOT_PATTERN)),
  /** Where the element is marked, in image pixels; null if off-screen. */
  mark: z.nullable(RectSchema),
  image: z.strictObject({
    width: z.number().check(z.positive()),
    height: z.number().check(z.positive()),
  }),
  details: TechnicalDetailsSchema,
});

export type Draft = z.infer<typeof DraftSchema>;

export type SizeCheck = { ok: true } | { ok: false; error: string };

/** Fails with a readable message when the screenshot is too big to store. */
export function checkScreenshotSize(
  dataUrl: string,
  max: number = MAX_SCREENSHOT_CHARS,
): SizeCheck {
  if (dataUrl.length <= max) {
    return { ok: true };
  }

  return {
    ok: false,
    error: `The screenshot is ${formatMegabytes(dataUrl.length)}, which is more than the ${formatMegabytes(max)} Bug Reporter can keep. Make the browser window smaller and try again.`,
  };
}

function formatMegabytes(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** Reads and validates the draft id from the report page's query string. */
export function readDraftId(search: string): string | null {
  const id = new URLSearchParams(search).get('id');
  const parsed = DraftIdSchema.safeParse(id);
  return parsed.success ? parsed.data : null;
}

/**
 * Milliseconds to wait before the next `captureVisibleTab` call so that two
 * calls are never closer than `minIntervalMs` (Chrome allows two per second).
 */
export function captureDelayMs(
  lastCaptureAt: number | null,
  now: number,
  minIntervalMs = 550,
): number {
  if (lastCaptureAt === null) {
    return 0;
  }

  return Math.max(0, lastCaptureAt + minIntervalMs - now);
}

/** A download file name matching the screenshot's image type. */
export function screenshotFileName(dataUrl: string): string {
  return dataUrl.startsWith('data:image/jpeg')
    ? 'bug-screenshot.jpg'
    : 'bug-screenshot.png';
}
