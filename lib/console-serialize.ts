import { MAX_CONSOLE_MESSAGE } from './console-constants.ts';

/** How deep objects and arrays are shown. */
export const MAX_DEPTH = 3;
/** Entries shown per object or array. */
export const MAX_ENTRIES = 20;
/** Longest string shown inside an object or array. */
export const MAX_NESTED_STRING = 200;

export interface SerializeOptions {
  /** True for DOM nodes. Passed in so the check uses the page's own `Node`. */
  isNode?: (value: object) => boolean;
}

interface Context {
  /** Characters still allowed. Stops the work early on huge values. */
  budget: number;
  /** Objects being shown right now, to spot circular references. */
  ancestors: Set<object>;
  isNode: (value: object) => boolean;
}

/**
 * Turns console.error arguments into one line of text, like DevTools would
 * show them, without running page code where avoidable:
 *
 * - getters of objects and arrays are never called (only own data
 *   properties are read); a Proxy's traps can still run, and are caught;
 * - DOM nodes show their tag, id and classes, never text, attributes or
 *   input values;
 * - depth, entries and total length are limited;
 * - anything that throws while being read shows as "[unreadable]".
 */
export function serializeArgs(
  args: readonly unknown[],
  options: SerializeOptions = {},
): string {
  const context: Context = {
    budget: MAX_CONSOLE_MESSAGE,
    ancestors: new Set(),
    isNode: options.isNode ?? (() => false),
  };

  const parts: string[] = [];
  for (const arg of args) {
    if (context.budget <= 0) {
      parts.push('…');
      break;
    }
    const text = serialize(arg, 0, context, true);
    context.budget -= text.length + 1;
    parts.push(text);
  }
  return cut(parts.join(' '), MAX_CONSOLE_MESSAGE);
}

/** The message and stack of an Error, or null for any other value. */
export function describeError(
  value: unknown,
): { message: string; stack: string | null } | null {
  try {
    if (!isErrorLike(value)) {
      return null;
    }
    const name = readString(value, 'name', true) ?? 'Error';
    const message = readString(value, 'message', true) ?? '';
    const stack = readString(value, 'stack', true);
    return {
      message: cut(
        message === '' ? name : `${name}: ${message}`,
        MAX_CONSOLE_MESSAGE,
      ),
      stack: stack === null ? null : cut(stack, MAX_CONSOLE_MESSAGE * 4),
    };
  } catch {
    return { message: '[unreadable error]', stack: null };
  }
}

function serialize(
  value: unknown,
  depth: number,
  context: Context,
  topLevel: boolean,
): string {
  try {
    switch (typeof value) {
      case 'string':
        return topLevel
          ? cut(value, Math.max(context.budget, 1))
          : `"${cut(value, Math.min(MAX_NESTED_STRING, Math.max(context.budget, 1)))}"`;
      case 'number':
      case 'boolean':
      case 'undefined':
        return String(value);
      case 'bigint':
        return `${String(value)}n`;
      case 'symbol':
        return value.toString();
      case 'function':
        return `[Function ${readString(value, 'name') || 'anonymous'}]`;
      case 'object':
        return value === null ? 'null' : serializeObject(value, depth, context);
    }
  } catch {
    return '[unreadable]';
  }
  return '[unreadable]';
}

function serializeObject(
  value: object,
  depth: number,
  context: Context,
): string {
  if (context.ancestors.has(value)) {
    return '[Circular]';
  }

  if (context.isNode(value)) {
    return describeNode(value);
  }

  const error = describeError(value);
  if (error) {
    return error.message;
  }

  const isArray = Array.isArray(value);
  if (depth >= MAX_DEPTH) {
    return isArray ? '[Array]' : '[Object]';
  }

  context.ancestors.add(value);
  try {
    const keys = Object.keys(value);
    const shown: string[] = [];
    for (const key of keys.slice(0, MAX_ENTRIES)) {
      if (context.budget <= 0) {
        break;
      }
      const entry = serializeEntry(value, key, depth, context, isArray);
      context.budget -= entry.length + 2;
      shown.push(entry);
    }
    if (keys.length > shown.length) {
      shown.push(`… ${keys.length - shown.length} more`);
    }

    if (isArray) {
      return `[${shown.join(', ')}]`;
    }
    const tag = tagOf(value);
    const prefix = tag === 'Object' ? '' : `${tag} `;
    return `${prefix}{${shown.join(', ')}}`;
  } finally {
    context.ancestors.delete(value);
  }
}

function serializeEntry(
  value: object,
  key: string,
  depth: number,
  context: Context,
  isArray: boolean,
): string {
  let shown: string;
  try {
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (!descriptor) {
      shown = '[unreadable]';
    } else if ('value' in descriptor) {
      shown = serialize(descriptor.value, depth + 1, context, false);
    } else {
      shown = '[getter]';
    }
  } catch {
    shown = '[unreadable]';
  }
  return isArray ? shown : `${cut(key, MAX_NESTED_STRING)}: ${shown}`;
}

function describeNode(node: object): string {
  try {
    const name = readString(node, 'nodeName', true)?.toLowerCase() ?? 'node';
    if (name.startsWith('#')) {
      return name;
    }
    const id = readString(node, 'id', true);
    const className = readString(node, 'className', true);
    const classes = (className ?? '')
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 3)
      .map((item) => `.${item}`)
      .join('');
    return `<${name}${id ? `#${id}` : ''}${classes}>`;
  } catch {
    return '<node>';
  }
}

function isErrorLike(value: unknown): value is object {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  // Works across frames, where `instanceof Error` would not.
  return value instanceof Error || tagOf(value) === 'Error';
}

function tagOf(value: object): string {
  try {
    return Object.prototype.toString.call(value).slice(8, -1);
  } catch {
    return 'Object';
  }
}

/**
 * Reads a string property by walking the prototype chain with descriptors.
 * Getters run only when `getters` is true: for DOM nodes and errors, whose
 * `nodeName`, `id`, `className` and `stack` can be built-in getters.
 */
function readString(
  value: object,
  key: string,
  getters = false,
): string | null {
  let current: object | null = value;
  for (let level = 0; current !== null && level < 10; level += 1) {
    const descriptor = Object.getOwnPropertyDescriptor(current, key);
    if (descriptor) {
      let read: unknown;
      const getter: unknown = Reflect.get(descriptor, 'get');
      if ('value' in descriptor) {
        read = descriptor.value;
      } else if (getters && typeof getter === 'function') {
        read = Reflect.apply(getter, value, []);
      }
      return typeof read === 'string' ? read : null;
    }
    current = Reflect.getPrototypeOf(current);
  }
  return null;
}

/** Cuts text to `max` characters without splitting an emoji. */
export function cut(text: string, max: number): string {
  if (text.length <= max) {
    return text;
  }
  let end = Math.max(max - 1, 0);
  const code = text.charCodeAt(end - 1);
  if (code >= 0xd800 && code <= 0xdbff) {
    end -= 1;
  }
  return `${text.slice(0, end)}…`;
}
