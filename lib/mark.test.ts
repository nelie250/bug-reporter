import { describe, expect, it, vi } from 'vitest';

import {
  computeMarkBox,
  drawMark,
  MARK_COLOR,
  markLineWidth,
  type MarkContext,
} from './mark.ts';

const viewport = { width: 1000, height: 800 };
const rect = { x: 10, y: 20, width: 100, height: 50 };

describe('computeMarkBox: display scaling', () => {
  it.each([
    // ratio, expected box
    [1, { x: 10, y: 20, width: 100, height: 50 }],
    // 12.5 -> 12, 137.5 -> 138; 25 -> 25, 87.5 -> 88
    [1.25, { x: 12, y: 25, width: 126, height: 63 }],
    [1.5, { x: 15, y: 30, width: 150, height: 75 }],
    [2, { x: 20, y: 40, width: 200, height: 100 }],
  ])('scales by the image size at ratio %s', (ratio, expected) => {
    const image = {
      width: viewport.width * ratio,
      height: viewport.height * ratio,
    };
    const box = computeMarkBox({ rect, viewport, image });
    expect(box?.rect).toEqual(expected);
    expect(box?.scale).toBe(ratio);
  });

  it('rounds outward so the box never cuts into the element', () => {
    const box = computeMarkBox({
      rect: { x: 10.3, y: 10.3, width: 10.3, height: 10.3 },
      viewport,
      image: { width: 1250, height: 1000 },
    });
    // 12.875 -> 12, 25.75 -> 26
    expect(box?.rect).toEqual({ x: 12, y: 12, width: 14, height: 14 });
  });
});

describe('computeMarkBox: browser zoom', () => {
  it('handles 150% zoom at 100% display scaling', () => {
    // A 1200 px wide window at 150% zoom has an 800 CSS px viewport.
    const box = computeMarkBox({
      rect: { x: 100, y: 100, width: 200, height: 40 },
      viewport: { width: 800, height: 600 },
      image: { width: 1200, height: 900 },
    });
    expect(box?.rect).toEqual({ x: 150, y: 150, width: 300, height: 60 });
  });

  it('handles 90% zoom at 150% display scaling (pixel ratio 1.35)', () => {
    const box = computeMarkBox({
      rect: { x: 100, y: 100, width: 100, height: 100 },
      viewport: { width: 1000, height: 600 },
      image: { width: 1350, height: 810 },
    });
    expect(box?.rect).toEqual({ x: 135, y: 135, width: 135, height: 135 });
    expect(box?.scale).toBeCloseTo(1.35);
  });

  it('stays inside the image when innerWidth is rounded at odd zoom levels', () => {
    // 1280 / 1.5 = 853.33, which innerWidth reports as 853.
    const box = computeMarkBox({
      rect: { x: 800, y: 0, width: 53, height: 20 },
      viewport: { width: 853, height: 480 },
      image: { width: 1280, height: 720 },
    });
    expect(box).not.toBeNull();
    if (box) {
      expect(box.rect.x + box.rect.width).toBeLessThanOrEqual(1280);
      expect(box.rect.x).toBe(1200);
    }
  });
});

describe('computeMarkBox: elements partly or fully off-screen', () => {
  const image = { width: 2000, height: 1600 };

  it('clamps an element that starts left of and above the viewport', () => {
    const box = computeMarkBox({
      rect: { x: -50, y: -30, width: 100, height: 60 },
      viewport,
      image,
    });
    expect(box?.rect).toEqual({ x: 0, y: 0, width: 100, height: 60 });
  });

  it('clamps an element that extends past the right and bottom edges', () => {
    const box = computeMarkBox({
      rect: { x: 950, y: 700, width: 300, height: 400 },
      viewport,
      image,
    });
    expect(box?.rect).toEqual({ x: 1900, y: 1400, width: 100, height: 200 });
  });

  it('clamps an element larger than the viewport to the whole image', () => {
    const box = computeMarkBox({
      rect: { x: -10, y: -5000, width: 5000, height: 20000 },
      viewport,
      image,
    });
    expect(box?.rect).toEqual({ x: 0, y: 0, width: 2000, height: 1600 });
  });

  it.each([
    ['above the viewport', { x: 10, y: -200, width: 100, height: 50 }],
    ['below the viewport', { x: 10, y: 900, width: 100, height: 50 }],
    ['left of the viewport', { x: -300, y: 10, width: 100, height: 50 }],
    ['right of the viewport', { x: 1000, y: 10, width: 100, height: 50 }],
  ])('returns null for an element entirely %s', (_label, offscreen) => {
    expect(computeMarkBox({ rect: offscreen, viewport, image })).toBeNull();
  });

  it('returns null for a zero-size element', () => {
    expect(
      computeMarkBox({
        rect: { x: 10, y: 10, width: 0, height: 0 },
        viewport,
        image,
      }),
    ).toBeNull();
  });

  it('returns null for an empty viewport or image', () => {
    expect(
      computeMarkBox({ rect, viewport: { width: 0, height: 800 }, image }),
    ).toBeNull();
    expect(
      computeMarkBox({ rect, viewport, image: { width: 0, height: 0 } }),
    ).toBeNull();
  });
});

function fakeContext(): MarkContext & {
  strokes: { lineWidth: number; color: unknown; args: number[] }[];
} {
  const strokes: { lineWidth: number; color: unknown; args: number[] }[] = [];
  const ctx = {
    strokes,
    lineWidth: 1,
    strokeStyle: '#000000',
    save: vi.fn(),
    restore: vi.fn(),
    strokeRect(x: number, y: number, w: number, h: number) {
      strokes.push({
        lineWidth: ctx.lineWidth,
        color: ctx.strokeStyle,
        args: [x, y, w, h],
      });
    },
  };
  return ctx;
}

describe('drawMark', () => {
  it('scales the stroke with the image and keeps it inside the box', () => {
    const ctx = fakeContext();
    drawMark(ctx, { rect: { x: 0, y: 0, width: 200, height: 100 }, scale: 2 });

    expect(ctx.save).toHaveBeenCalledTimes(1);
    expect(ctx.restore).toHaveBeenCalledTimes(1);
    expect(ctx.strokes).toHaveLength(2);

    const red = ctx.strokes[1];
    expect(red?.color).toBe(MARK_COLOR);
    expect(red?.lineWidth).toBe(6);
    // Inset by half the stroke on every side.
    expect(red?.args).toEqual([3, 3, 194, 94]);
  });

  it('shrinks the stroke for boxes too thin to hold it', () => {
    const ctx = fakeContext();
    drawMark(ctx, { rect: { x: 5, y: 5, width: 4, height: 100 }, scale: 1 });

    for (const stroke of ctx.strokes) {
      expect(stroke.lineWidth).toBeLessThanOrEqual(2);
      const [x, , w] = stroke.args;
      expect(x).toBeGreaterThanOrEqual(5);
      expect((x ?? 0) + (w ?? 0)).toBeLessThanOrEqual(9);
    }
  });

  it('never uses a stroke thinner than 2 image pixels', () => {
    expect(markLineWidth(0.25)).toBe(2);
    expect(markLineWidth(1)).toBe(3);
    expect(markLineWidth(1.5)).toBe(5);
  });
});
