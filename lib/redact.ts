/** What replaces a secret. */
export const REDACTED = '[redacted]';
/** What replaces an email address. */
export const REDACTED_EMAIL = '[email]';

/**
 * Names that usually hold a secret, matched at the end of a key so that
 * `csrf_token`, `x-api-key` and `userPassword` count too.
 */
const SECRET_KEY =
  '[A-Za-z0-9_-]*?(?:api[_-]?key|token|password|passwd|pwd|secret|auth|authorization|session[_-]?id|sessionid|cookie|credentials?)';

/** "Bearer abc.def" and "Basic dXNlcjpwYXNz". */
const AUTH_SCHEME = /\b(Bearer|Basic)\s+[A-Za-z0-9\-._~+/]+=*/gi;

/** Three base64url parts starting with "eyJ", the shape of a JSON Web Token. */
const JWT = /\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]*/g;

/** token=abc in a query string or form body. */
const KEY_EQUALS = new RegExp(
  `(?<![A-Za-z0-9_-])(${SECRET_KEY})=(?!\\[redacted)([^&\\s"'#,;]+)`,
  'gi',
);

/** "password": "abc", 'token': 'abc' in JSON or object literals. */
const QUOTED_KEY_VALUE = new RegExp(
  `(["'])(${SECRET_KEY})\\1(\\s*:\\s*)(["'])(?:\\\\.|(?!\\4)[^\\\\])*\\4`,
  'gi',
);

/**
 * token: "abc" with an unquoted key, as the console serializer prints logged
 * objects: {orderId: 1042, token: "abc"}.
 */
const BARE_KEY_QUOTED_VALUE = new RegExp(
  `(?<![A-Za-z0-9_"'-])(${SECRET_KEY})(\\s*:\\s*)(["'])(?:\\\\.|(?!\\3)[^\\\\])*\\3`,
  'gi',
);

/** token: abc, without quotes (logged objects, headers). */
const PLAIN_KEY_VALUE = new RegExp(
  `(?<![A-Za-z0-9_-])(${SECRET_KEY})(\\s*:\\s*)(?!\\[redacted|Bearer\\b|Basic\\b|["'])([^\\s,;}\\]]+)`,
  'gi',
);

// Starts only at the beginning of a run, so a long run without "@" is
// scanned once instead of once per character.
const EMAIL =
  /(?<![A-Za-z0-9._%+-])[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g;

/**
 * Hides values that look like secrets or personal data in text the page
 * logged: auth headers, JWTs, secret-looking parameters and fields, and
 * email addresses. This catches common shapes only; the tester still reviews
 * every error before it goes into an issue.
 */
export function redactSecrets(text: string): string {
  return text
    .replace(AUTH_SCHEME, `$1 ${REDACTED}`)
    .replace(JWT, REDACTED)
    .replace(QUOTED_KEY_VALUE, `$1$2$1$3$4${REDACTED}$4`)
    .replace(BARE_KEY_QUOTED_VALUE, `$1$2$3${REDACTED}$3`)
    .replace(KEY_EQUALS, `$1=${REDACTED}`)
    .replace(PLAIN_KEY_VALUE, `$1$2${REDACTED}`)
    .replace(EMAIL, REDACTED_EMAIL);
}
