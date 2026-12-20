// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';

import { buildUniqueSelector } from './selector.ts';

function selectorFor(element: Element): string {
  const selector = buildUniqueSelector(element);
  expect(selector).toBeTypeOf('string');

  if (!selector) {
    throw new Error('Expected a selector');
  }

  const matches = element.ownerDocument.querySelectorAll(selector);
  expect(matches).toHaveLength(1);
  expect(matches[0]).toBe(element);
  return selector;
}

describe('buildUniqueSelector', () => {
  it('uses an escaped unique id with special characters', () => {
    const element = document.createElement('div');
    element.id = 'user:1.active';
    document.body.append(element);

    const selector = selectorFor(element);

    expect(selector).toBe('#user\\:1\\.active');
    expect(document.querySelectorAll(selector)[0]).toBe(element);
  });

  it('escapes an id that starts with a digit', () => {
    const element = document.createElement('div');
    element.id = '123 panel';
    document.body.append(element);

    const selector = selectorFor(element);

    expect(selector).toContain('\\31');
    expect(selector).toContain('\\ ');
  });

  it('escapes an id containing quotes and markup', () => {
    const element = document.createElement('div');
    element.id = '"><img src=x>';
    document.body.append(element);

    const selector = selectorFor(element);

    expect(selector.startsWith('#')).toBe(true);
    expect(selector).not.toContain('"><img');
  });

  it('falls back to a unique path when ids are duplicated', () => {
    document.body.innerHTML = `
      <div id="duplicate" class="item">First</div>
      <div id="duplicate" class="item">Second</div>
    `;
    const first = document.querySelectorAll('#duplicate')[0];
    const second = document.querySelectorAll('#duplicate')[1];

    if (!first || !second) {
      throw new Error('Fixture elements missing');
    }

    const firstSelector = selectorFor(first);
    const secondSelector = selectorFor(second);

    expect(firstSelector).not.toBe('#duplicate');
    expect(secondSelector).not.toBe('#duplicate');
    expect(firstSelector).not.toBe(secondSelector);
  });

  it('distinguishes identical sibling elements with nth-of-type', () => {
    document.body.innerHTML = `
      <div class="row">
        <button class="duplicate" type="button">Send</button>
        <button class="duplicate" type="button">Send</button>
      </div>
    `;
    const buttons = document.querySelectorAll('button');
    const first = buttons[0];
    const second = buttons[1];

    if (!first || !second) {
      throw new Error('Fixture buttons missing');
    }

    const firstSelector = selectorFor(first);
    const secondSelector = selectorFor(second);

    expect(firstSelector).toContain(':nth-of-type(1)');
    expect(secondSelector).toContain(':nth-of-type(2)');
    expect(firstSelector).not.toBe(secondSelector);
  });

  it('never includes generated class names', () => {
    document.body.innerHTML = `
      <div class="css-1a2b3c sc-xyz"><span class="jss42">Text</span></div>
    `;
    const target = document.querySelector('span');

    if (!target) {
      throw new Error('Fixture target missing');
    }

    const selector = selectorFor(target);

    expect(selector).not.toContain('css-1a2b3c');
    expect(selector).not.toContain('sc-xyz');
    expect(selector).not.toContain('jss42');
  });

  it('anchors below the nearest unique ancestor id', () => {
    document.body.innerHTML = `
      <section id="account">
        <div><button type="button">Save</button></div>
      </section>
    `;
    const button = document.querySelector('button');

    if (!button) {
      throw new Error('Fixture button missing');
    }

    const selector = selectorFor(button);

    expect(selector).toBe('#account > div > button');
  });

  it('ignores a non-unique ancestor id and keeps walking up', () => {
    document.body.innerHTML = `
      <div id="dup"><span class="first">A</span></div>
      <div id="dup"><span class="second">B</span></div>
    `;
    const secondSpan = document
      .querySelectorAll('#dup')[1]
      ?.querySelector('span');

    if (!secondSpan) {
      throw new Error('Fixture span missing');
    }

    const selector = selectorFor(secondSpan);

    expect(selector).not.toContain('#dup');
    expect(selector).toContain(':nth-of-type(2)');
  });

  it('returns null for a detached element', () => {
    const element = document.createElement('div');
    element.id = 'orphan';

    expect(buildUniqueSelector(element)).toBeNull();
  });

  it('returns null for an element inside a shadow root', () => {
    const host = document.createElement('div');
    document.body.append(host);
    const shadow = host.attachShadow({ mode: 'open' });
    const inner = document.createElement('span');
    shadow.append(inner);

    expect(buildUniqueSelector(inner)).toBeNull();
  });

  it('returns html and body for the document roots', () => {
    expect(buildUniqueSelector(document.documentElement)).toBe('html');
    expect(buildUniqueSelector(document.body)).toBe('body');
  });
});
