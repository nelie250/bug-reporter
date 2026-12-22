/*
 * Limits and names shared by the console scripts. This module has no
 * imports, so console-main.js, which runs in the page's world, does not
 * bundle Zod or anything else it does not need.
 */

/** Longest error message kept, in characters. */
export const MAX_CONSOLE_MESSAGE = 1000;
/** Stack lines kept per error. */
export const MAX_STACK_LINES = 10;
/** Longest stack line kept, in characters. */
export const MAX_STACK_LINE = 300;
/** Errors kept per page: only the most recent ones. */
export const MAX_CONSOLE_ENTRIES = 20;
/** Highest repeat count shown for an error logged again and again. */
export const MAX_REPEAT_COUNT = 9999;
/**
 * Longest event detail the relay will read from the page. Anything longer is
 * dropped before parsing, so a hostile page cannot make the relay do much
 * work.
 */
export const MAX_EVENT_DETAIL = 20_000;

/** Name of the DOM event the main-world script sends to the relay. */
export const CONSOLE_EVENT_NAME = 'bug-reporter:console';
