import type { ElementPickedMessage } from './messages.ts';

/** A valid `element-picked` message. Tests copy and break it. */
export function validMessage(): ElementPickedMessage {
  return {
    type: 'element-picked',
    element: {
      selector: '#save',
      tag: 'button',
      role: 'button',
      rect: { x: 10, y: 20, width: 100, height: 30 },
      scroll: { x: 0, y: 400 },
    },
    page: {
      url: 'https://example.com/cart?id=1#top',
      viewport: { width: 1280, height: 720 },
      devicePixelRatio: 1.25,
      language: 'en-US',
    },
  };
}
