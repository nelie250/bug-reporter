// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';

import { buildElementPickedMessage, getElementRole } from './element.ts';

function html(markup: string): Element {
  document.body.innerHTML = markup;
  const element = document.body.firstElementChild;
  if (!element) {
    throw new Error('Expected an element');
  }
  return element;
}

function setRect(element: Element, x: number, y: number, w: number, h: number) {
  Object.defineProperty(element, 'getBoundingClientRect', {
    configurable: true,
    value: () => ({
      x,
      y,
      left: x,
      top: y,
      width: w,
      height: h,
      right: x + w,
      bottom: y + h,
      toJSON: () => ({}),
    }),
  });
}

afterEach(() => {
  document.body.innerHTML = '';
});

describe('getElementRole', () => {
  it.each([
    ['<div role="tab"></div>', 'tab'],
    ['<div role=" menuitem  option "></div>', 'menuitem'],
    ['<button></button>', 'button'],
    ['<a href="/x">x</a>', 'link'],
    ['<a>x</a>', null],
    ['<input type="checkbox">', 'checkbox'],
    ['<input>', 'textbox'],
    ['<input type="hidden">', null],
    ['<h3>x</h3>', 'heading'],
    ['<nav></nav>', 'navigation'],
    ['<section></section>', null],
    ['<section aria-label="Cart"></section>', 'region'],
    ['<section title="Cart"></section>', 'region'],
    ['<section aria-label="   "></section>', null],
    ['<section role="tabpanel"></section>', 'tabpanel'],
    ['<div></div>', null],
    ['<span></span>', null],
  ])('%s -> %s', (markup, role) => {
    expect(getElementRole(html(markup))).toBe(role);
  });
});

describe('getElementRole: <section> named by aria-labelledby', () => {
  it('is a region when the referenced element has text', () => {
    document.body.innerHTML =
      '<h2 id="cart-title">Your cart</h2><section aria-labelledby="cart-title"></section>';
    const section = document.querySelector('section');
    expect(section && getElementRole(section)).toBe('region');
  });

  it('is a region when one of several ids resolves to a named element', () => {
    document.body.innerHTML =
      '<span id="a"></span><span id="b" aria-label="Cart"></span><section aria-labelledby="missing a b"></section>';
    const section = document.querySelector('section');
    expect(section && getElementRole(section)).toBe('region');
  });

  it('has no role when the referenced element is missing or empty', () => {
    document.body.innerHTML =
      '<h2 id="empty">  </h2><section id="s1" aria-labelledby="empty"></section><section id="s2" aria-labelledby="nope"></section>';
    for (const id of ['s1', 's2']) {
      const section = document.getElementById(id);
      expect(section && getElementRole(section)).toBeNull();
    }
  });

  it('resolves ids inside the same shadow root', () => {
    const host = document.createElement('div');
    document.body.append(host);
    const shadow = host.attachShadow({ mode: 'open' });
    shadow.innerHTML =
      '<h2 id="t">Inside</h2><section aria-labelledby="t"></section>';
    const section = shadow.querySelector('section');
    expect(section && getElementRole(section)).toBe('region');
  });
});

describe('getElementRole: roles that depend on a name or on context', () => {
  function roleOf(markup: string, selector: string): string | null {
    document.body.innerHTML = markup;
    const element = document.querySelector(selector);
    if (!element) {
      throw new Error(`No element for ${selector}`);
    }
    return getElementRole(element);
  }

  describe('<form>', () => {
    it.each([
      ['<form aria-label="Login"></form>', 'form'],
      ['<form title="Login"></form>', 'form'],
      ['<h2 id="t">Login</h2><form aria-labelledby="t"></form>', 'form'],
    ])('%s is a form landmark', (markup, role) => {
      expect(roleOf(markup, 'form')).toBe(role);
    });

    it.each([
      '<form></form>',
      '<form aria-label=" "></form>',
      '<form aria-labelledby="missing"></form>',
    ])('%s has no role without a name', (markup) => {
      expect(roleOf(markup, 'form')).toBeNull();
    });
  });

  describe.each([
    ['header', 'banner'],
    ['footer', 'contentinfo'],
  ])('<%s>', (tag, landmark) => {
    it(`is ${landmark} at the top level of the page`, () => {
      expect(roleOf(`<${tag}></${tag}>`, tag)).toBe(landmark);
    });

    it(`is ${landmark} inside a plain <div>`, () => {
      expect(roleOf(`<div><div><${tag}></${tag}></div></div>`, tag)).toBe(
        landmark,
      );
    });

    it.each(['article', 'aside', 'main', 'nav', 'section'])(
      `has no role inside <%s>`,
      (ancestor) => {
        expect(
          roleOf(
            `<${ancestor}><div><${tag}></${tag}></div></${ancestor}>`,
            tag,
          ),
        ).toBeNull();
      },
    );

    it.each(['article', 'complementary', 'main', 'navigation', 'region'])(
      `has no role inside an element with role="%s"`,
      (role) => {
        expect(
          roleOf(`<div role="${role}"><${tag}></${tag}></div>`, tag),
        ).toBeNull();
      },
    );

    it('keeps an explicit role inside sectioning content', () => {
      expect(
        roleOf(`<article><${tag} role="banner"></${tag}></article>`, tag),
      ).toBe('banner');
    });
  });

  describe('<aside>', () => {
    it('is complementary at the top level of the page', () => {
      expect(roleOf('<aside></aside>', 'aside')).toBe('complementary');
    });

    it('is complementary inside <main> without a name', () => {
      expect(roleOf('<main><aside></aside></main>', 'aside')).toBe(
        'complementary',
      );
    });

    it.each(['article', 'aside', 'nav', 'section'])(
      'has no role inside <%s> without a name',
      (ancestor) => {
        expect(
          roleOf(
            `<${ancestor}><aside id="inner"></aside></${ancestor}>`,
            '#inner',
          ),
        ).toBeNull();
      },
    );

    it('has no role inside an element with role="region" without a name', () => {
      expect(
        roleOf('<div role="region"><aside></aside></div>', 'aside'),
      ).toBeNull();
    });

    it.each([
      '<article><aside aria-label="Related"></aside></article>',
      '<section><aside title="Related"></aside></section>',
      '<nav><h2 id="t">Related</h2><aside aria-labelledby="t"></aside></nav>',
    ])(
      'is complementary inside sectioning content with a name: %s',
      (markup) => {
        expect(roleOf(markup, 'aside')).toBe('complementary');
      },
    );
  });
});

describe('buildElementPickedMessage', () => {
  it('measures the element and page at call time', () => {
    const element = html('<button id="save" type="button">Save</button>');
    setRect(element, 10, 20, 100, 30);

    const result = buildElementPickedMessage(element, window);

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.message.type).toBe('element-picked');
      expect(result.message.element).toEqual({
        selector: '#save',
        tag: 'button',
        role: 'button',
        rect: { x: 10, y: 20, width: 100, height: 30 },
        scroll: { x: window.scrollX, y: window.scrollY },
      });
      expect(result.message.page.url).toBe(window.location.href);
      expect(result.message.page.viewport).toEqual({
        width: window.innerWidth,
        height: window.innerHeight,
      });
    }
  });

  it('uses the latest position if the element moved after the click', () => {
    const element = html('<button id="save" type="button">Save</button>');
    setRect(element, 10, 20, 100, 30);
    setRect(element, 10, 220, 100, 30);

    const result = buildElementPickedMessage(element, window);
    expect(result.ok && result.message.element.rect.y).toBe(220);
  });

  it('never includes input values', () => {
    const element = html('<input id="password" type="password">');
    if (element instanceof HTMLInputElement) {
      element.value = 'hunter2';
    }
    setRect(element, 0, 0, 100, 20);

    const result = buildElementPickedMessage(element, window);
    expect(JSON.stringify(result)).not.toContain('hunter2');
  });

  it('fails when the element was removed from the page', () => {
    const element = html('<button id="gone">x</button>');
    element.remove();

    const result = buildElementPickedMessage(element, window);
    expect(result).toEqual({
      ok: false,
      error:
        'The selected element was removed from the page before the screenshot. Try again.',
    });
  });

  it('fails when the measurement is not a valid number', () => {
    const element = html('<button id="weird">x</button>');
    setRect(element, Number.NaN, 0, 10, 10);

    const result = buildElementPickedMessage(element, window);
    expect(result.ok).toBe(false);
  });
});
