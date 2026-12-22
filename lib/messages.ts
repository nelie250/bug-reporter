import { z } from 'zod/mini';

/** Longest selector, URL or short text field accepted in a message. */
export const MAX_SELECTOR_LENGTH = 2000;
export const MAX_URL_LENGTH = 8192;
export const MAX_ERROR_LENGTH = 500;

const finiteNumber = z.number();
const nonNegative = z.number().check(z.nonnegative());
const positive = z.number().check(z.positive());

export const RectSchema = z.strictObject({
  x: finiteNumber,
  y: finiteNumber,
  width: nonNegative,
  height: nonNegative,
});

export type Rect = z.infer<typeof RectSchema>;

export const SizeSchema = z.strictObject({
  width: positive,
  height: positive,
});

export type Size = z.infer<typeof SizeSchema>;

/** The picked element, measured in CSS pixels relative to the viewport. */
export const PickedElementSchema = z.strictObject({
  selector: z.string().check(z.minLength(1), z.maxLength(MAX_SELECTOR_LENGTH)),
  tag: z.string().check(z.minLength(1), z.maxLength(64)),
  role: z.nullable(z.string().check(z.minLength(1), z.maxLength(64))),
  rect: RectSchema,
  scroll: z.strictObject({ x: finiteNumber, y: finiteNumber }),
});

export type PickedElement = z.infer<typeof PickedElementSchema>;

/** Facts about the page that only the content script can see. */
export const PageInfoSchema = z.strictObject({
  url: z.string().check(z.minLength(1), z.maxLength(MAX_URL_LENGTH)),
  viewport: SizeSchema,
  devicePixelRatio: positive,
  language: z.string().check(z.maxLength(35)),
});

export type PageInfo = z.infer<typeof PageInfoSchema>;

/** Content script -> background: the tester picked an element. */
export const ElementPickedMessageSchema = z.strictObject({
  type: z.literal('element-picked'),
  element: PickedElementSchema,
  page: PageInfoSchema,
});

export type ElementPickedMessage = z.infer<typeof ElementPickedMessageSchema>;

/** Background -> content script: the result of handling `element-picked`. */
export const PickResponseSchema = z.discriminatedUnion('ok', [
  z.strictObject({ ok: z.literal(true) }),
  z.strictObject({
    ok: z.literal(false),
    error: z.string().check(z.minLength(1), z.maxLength(MAX_ERROR_LENGTH)),
  }),
]);

export type PickResponse = z.infer<typeof PickResponseSchema>;

export function failure(error: string): PickResponse {
  const trimmed = error.trim() || 'Something went wrong.';
  return {
    ok: false,
    error:
      trimmed.length > MAX_ERROR_LENGTH
        ? `${trimmed.slice(0, MAX_ERROR_LENGTH - 1)}…`
        : trimmed,
  };
}
