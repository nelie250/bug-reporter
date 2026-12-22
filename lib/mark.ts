import type { Rect, Size } from './messages.ts';

export interface MarkInput {
  /** Element rectangle in CSS pixels, relative to the viewport. */
  rect: Rect;
  /** `innerWidth` / `innerHeight` of the page, in CSS pixels. */
  viewport: Size;
  /** Size of the captured image, in image pixels. */
  image: Size;
}

export interface MarkBox {
  /** Box in image pixels, always inside the image. */
  rect: Rect;
  /** Image pixels per CSS pixel, used to scale the stroke. */
  scale: number;
}

/**
 * Converts the element's CSS-pixel rectangle into image pixels.
 *
 * The scale is measured from the image itself (image width / viewport width)
 * instead of trusting `devicePixelRatio`, so it is correct for any display
 * scaling and any browser zoom. The box is clamped to the image. Returns null
 * when no part of the element is inside the captured area.
 */
export function computeMarkBox({
  rect,
  viewport,
  image,
}: MarkInput): MarkBox | null {
  if (
    viewport.width <= 0 ||
    viewport.height <= 0 ||
    image.width <= 0 ||
    image.height <= 0
  ) {
    return null;
  }

  const scaleX = image.width / viewport.width;
  const scaleY = image.height / viewport.height;

  const left = clamp(Math.floor(rect.x * scaleX), 0, image.width);
  const top = clamp(Math.floor(rect.y * scaleY), 0, image.height);
  const right = clamp(
    Math.ceil((rect.x + rect.width) * scaleX),
    0,
    image.width,
  );
  const bottom = clamp(
    Math.ceil((rect.y + rect.height) * scaleY),
    0,
    image.height,
  );

  if (right <= left || bottom <= top) {
    return null;
  }

  return {
    rect: { x: left, y: top, width: right - left, height: bottom - top },
    scale: Math.min(scaleX, scaleY),
  };
}

/** The canvas methods `drawMark` needs, so tests can pass a fake context. */
export type MarkContext = Pick<
  OffscreenCanvasRenderingContext2D,
  'save' | 'restore' | 'strokeRect' | 'strokeStyle' | 'lineWidth'
>;

export const MARK_COLOR = '#e11d48';
export const MARK_HALO_COLOR = '#ffffff';
const MARK_CSS_WIDTH = 3;

/** Stroke width in image pixels: 3 CSS pixels, never thinner than 2. */
export function markLineWidth(scale: number): number {
  return Math.max(2, Math.round(MARK_CSS_WIDTH * scale));
}

/**
 * Draws a red box with a thin white halo. Strokes are inset so they stay
 * fully inside the box, even when the box touches the image edge.
 */
export function drawMark(ctx: MarkContext, box: MarkBox): void {
  const red = markLineWidth(box.scale);
  const halo = red + 2;
  const { x, y, width, height } = box.rect;

  ctx.save();
  strokeInside(ctx, x, y, width, height, halo, MARK_HALO_COLOR);
  strokeInside(ctx, x, y, width, height, red, MARK_COLOR);
  ctx.restore();
}

function strokeInside(
  ctx: MarkContext,
  x: number,
  y: number,
  width: number,
  height: number,
  lineWidth: number,
  color: string,
): void {
  // Thin boxes cannot hold the full stroke; shrink it rather than overflow.
  const fitted = Math.min(lineWidth, width / 2, height / 2);
  if (fitted <= 0) {
    return;
  }

  const half = fitted / 2;
  ctx.lineWidth = fitted;
  ctx.strokeStyle = color;
  ctx.strokeRect(x + half, y + half, width - fitted, height - fitted);
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}
