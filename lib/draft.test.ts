import { describe, expect, it } from 'vitest';

import { buildTechnicalDetails } from './details.ts';
import {
  captureDelayMs,
  checkScreenshotSize,
  DraftSchema,
  MAX_SCREENSHOT_CHARS,
  readDraftId,
  screenshotFileName,
  STORAGE_SESSION_QUOTA_BYTES,
  type Draft,
} from './draft.ts';
import { validMessage } from './test-fixtures.ts';

const ID = '123e4567-e89b-42d3-a456-426614174000';

function validDraft(): Draft {
  const details = buildTechnicalDetails(
    validMessage(),
    'Chrome/143.0',
    new Date(0),
  );
  if (!details) {
    throw new Error('Expected details');
  }
  return {
    id: ID,
    createdAt: 0,
    screenshot: 'data:image/png;base64,iVBORw0KGgo=',
    mark: { x: 1, y: 2, width: 3, height: 4 },
    image: { width: 1280, height: 720 },
    details,
  };
}

describe('checkScreenshotSize', () => {
  it('keeps the limit below the storage.session quota', () => {
    expect(MAX_SCREENSHOT_CHARS).toBeLessThan(STORAGE_SESSION_QUOTA_BYTES);
  });

  it('accepts a screenshot at the limit', () => {
    expect(checkScreenshotSize('x'.repeat(100), 100)).toEqual({ ok: true });
  });

  it('rejects a screenshot over the limit with a readable size', () => {
    const result = checkScreenshotSize(
      'x'.repeat(3 * 1024 * 1024),
      2 * 1024 * 1024,
    );
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toContain('3.0 MB');
      expect(result.error).toContain('2.0 MB');
    }
  });
});

describe('DraftSchema', () => {
  it('accepts a valid draft, with or without a mark', () => {
    expect(DraftSchema.safeParse(validDraft()).success).toBe(true);
    expect(DraftSchema.safeParse({ ...validDraft(), mark: null }).success).toBe(
      true,
    );
  });

  it.each([
    ['a non-uuid id', { id: '../../etc' }],
    [
      'a non-image data URL',
      { screenshot: 'data:text/html;base64,PHNjcmlwdD4=' },
    ],
    ['a remote image URL', { screenshot: 'https://evil.example/x.png' }],
    [
      'a data URL with markup',
      { screenshot: 'data:image/png;base64,"><script>' },
    ],
    [
      'a screenshot over the limit',
      {
        screenshot: `data:image/png;base64,${'A'.repeat(MAX_SCREENSHOT_CHARS)}`,
      },
    ],
    ['missing details', { details: undefined }],
  ])('rejects %s', (_label, change) => {
    expect(DraftSchema.safeParse({ ...validDraft(), ...change }).success).toBe(
      false,
    );
  });
});

describe('readDraftId', () => {
  it('reads a valid id', () => {
    expect(readDraftId(`?id=${ID}`)).toBe(ID);
  });

  it.each(['', '?', '?id=', '?id=abc', `?id=${ID.toUpperCase()}x`, '?other=1'])(
    'rejects %j',
    (search) => {
      expect(readDraftId(search)).toBeNull();
    },
  );
});

describe('captureDelayMs', () => {
  it('does not wait for the first capture', () => {
    expect(captureDelayMs(null, 1000)).toBe(0);
  });

  it('waits until the minimum interval has passed', () => {
    expect(captureDelayMs(1000, 1100)).toBe(450);
    expect(captureDelayMs(1000, 1550)).toBe(0);
    expect(captureDelayMs(1000, 5000)).toBe(0);
  });
});

describe('screenshotFileName', () => {
  it('matches the image type', () => {
    expect(screenshotFileName('data:image/png;base64,AAAA')).toBe(
      'bug-screenshot.png',
    );
    expect(screenshotFileName('data:image/jpeg;base64,AAAA')).toBe(
      'bug-screenshot.jpg',
    );
  });
});

describe('DraftSchema: drafts saved by older versions', () => {
  it('loads an M4 draft without console fields, with defaults', () => {
    const details = buildTechnicalDetails(
      validMessage(),
      'Mozilla/5.0 Chrome/143.0.0.0',
      new Date(0),
    );
    if (!details) {
      throw new Error('Expected details');
    }
    const { consoleRecording, consoleErrors, ...m4Details } = details;
    void consoleRecording;
    void consoleErrors;
    const m4Draft: unknown = {
      id: '123e4567-e89b-42d3-a456-426614174000',
      createdAt: 0,
      screenshot: 'data:image/png;base64,AAAA',
      mark: null,
      image: { width: 10, height: 10 },
      details: m4Details,
    };

    const parsed = DraftSchema.safeParse(m4Draft);

    expect(parsed.success).toBe(true);
    expect(parsed.data?.details.consoleRecording).toBe('off');
    expect(parsed.data?.details.consoleErrors).toEqual([]);
  });

  it('still rejects console errors of the wrong shape', () => {
    const details = buildTechnicalDetails(
      validMessage(),
      'Mozilla/5.0 Chrome/143.0.0.0',
      new Date(0),
    );
    const broken: unknown = {
      id: '123e4567-e89b-42d3-a456-426614174000',
      createdAt: 0,
      screenshot: 'data:image/png;base64,AAAA',
      mark: null,
      image: { width: 10, height: 10 },
      details: { ...details, consoleErrors: [{ message: 'x' }] },
    };
    expect(DraftSchema.safeParse(broken).success).toBe(false);
  });
});
