import { z } from 'zod/mini';

import {
  MAX_CONSOLE_ENTRIES,
  MAX_CONSOLE_MESSAGE,
  MAX_EVENT_DETAIL,
  MAX_REPEAT_COUNT,
  MAX_STACK_LINE,
  MAX_STACK_LINES,
} from './console-constants.ts';

export {
  CONSOLE_EVENT_NAME,
  MAX_CONSOLE_ENTRIES,
  MAX_CONSOLE_MESSAGE,
  MAX_EVENT_DETAIL,
  MAX_REPEAT_COUNT,
  MAX_STACK_LINE,
  MAX_STACK_LINES,
} from './console-constants.ts';

export const CONSOLE_KINDS = [
  'console.error',
  'error',
  'unhandledrejection',
] as const;

export type ConsoleKind = (typeof CONSOLE_KINDS)[number];

export const CONSOLE_KIND_LABELS: Record<ConsoleKind, string> = {
  'console.error': 'console.error',
  error: 'Uncaught error',
  unhandledrejection: 'Unhandled promise rejection',
};

const timestamp = z.number().check(z.nonnegative());

/**
 * What the main-world script sends. It comes from the page's own JavaScript
 * world, so the page can read, fake or flood it: the relay validates it and
 * then shortens and redacts it with `normalizeEvent`.
 */
export const RawConsoleEventSchema = z.strictObject({
  kind: z.enum(CONSOLE_KINDS),
  message: z.string().check(z.maxLength(MAX_EVENT_DETAIL)),
  stack: z.nullable(z.string().check(z.maxLength(MAX_EVENT_DETAIL))),
  at: timestamp,
});

export type RawConsoleEvent = z.infer<typeof RawConsoleEventSchema>;

/** One error as kept by the relay and stored in a report. */
export const ConsoleEntrySchema = z.strictObject({
  kind: z.enum(CONSOLE_KINDS),
  message: z.string().check(z.maxLength(MAX_CONSOLE_MESSAGE)),
  stack: z
    .array(z.string().check(z.maxLength(MAX_STACK_LINE)))
    .check(z.maxLength(MAX_STACK_LINES)),
  /** When it last happened, by the page's clock (milliseconds). */
  at: timestamp,
  /** How many times in a row it happened. */
  count: z.int().check(z.gte(1), z.lte(MAX_REPEAT_COUNT)),
});

export type ConsoleEntry = z.infer<typeof ConsoleEntrySchema>;

export const ConsoleEntriesSchema = z
  .array(ConsoleEntrySchema)
  .check(z.maxLength(MAX_CONSOLE_ENTRIES));

export const CONSOLE_RECORDING_STATES = ['on', 'off'] as const;

export type ConsoleRecording = (typeof CONSOLE_RECORDING_STATES)[number];

/** Background or popup -> relay: send the recorded errors. */
export const GetConsoleErrorsRequestSchema = z.strictObject({
  type: z.literal('get-console-errors'),
});

export type GetConsoleErrorsRequest = z.infer<
  typeof GetConsoleErrorsRequestSchema
>;

/** Relay -> background or popup. Any answer also means the relay is running. */
export const GetConsoleErrorsResponseSchema = z.strictObject({
  errors: ConsoleEntriesSchema,
});

export type GetConsoleErrorsResponse = z.infer<
  typeof GetConsoleErrorsResponseSchema
>;

/** Popup -> background: start or stop recording on one exact origin. */
export const RecordingRequestSchema = z.strictObject({
  type: z.enum(['recording-enable', 'recording-disable']),
  pattern: z.string().check(z.minLength(1), z.maxLength(300)),
});

export type RecordingRequest = z.infer<typeof RecordingRequestSchema>;

/** Background -> popup: the result of a recording request. */
export const RecordingResponseSchema = z.discriminatedUnion('ok', [
  z.strictObject({
    ok: z.literal(true),
    /**
     * Only for recording-disable: false when Chrome kept the site access,
     * for example because it is set to all sites.
     */
    accessRemoved: z.optional(z.boolean()),
  }),
  z.strictObject({
    ok: z.literal(false),
    error: z.string().check(z.minLength(1), z.maxLength(500)),
  }),
]);

export type RecordingResponse = z.infer<typeof RecordingResponseSchema>;

/**
 * Reads the detail of a console event from the page. Returns null for
 * anything that is not a short JSON string of the expected shape.
 */
export function decodeConsoleEvent(detail: unknown): RawConsoleEvent | null {
  if (typeof detail !== 'string' || detail.length > MAX_EVENT_DETAIL) {
    return null;
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(detail);
  } catch {
    return null;
  }

  const result = RawConsoleEventSchema.safeParse(parsed);
  return result.success ? result.data : null;
}
