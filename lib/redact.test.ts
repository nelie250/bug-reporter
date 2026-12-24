import { describe, expect, it } from 'vitest';

import { REDACTED, REDACTED_EMAIL, redactSecrets } from './redact.ts';

const JWT =
  'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dozjgNryP4J3jVmNHl0w5N_XgL0n3I9PlFUP0THsR8U';

describe('redactSecrets', () => {
  it.each([
    [
      'Authorization: Bearer abc.DEF-123_x',
      `Authorization: Bearer ${REDACTED}`,
    ],
    ['bearer abc123==', `bearer ${REDACTED}`],
    ['Basic dXNlcjpwYXNz', `Basic ${REDACTED}`],
  ])('hides the auth header in %j', (text, expected) => {
    expect(redactSecrets(text)).toBe(expected);
  });

  it('hides a JWT anywhere in the text', () => {
    expect(redactSecrets(`session ${JWT} expired`)).toBe(
      `session ${REDACTED} expired`,
    );
  });

  it.each([
    ['GET /api?api_key=abc123&page=2', `GET /api?api_key=${REDACTED}&page=2`],
    ['?apikey=abc', `?apikey=${REDACTED}`],
    ['&access_token=xyz#top', `&access_token=${REDACTED}#top`],
    ['?token=t0k3n', `?token=${REDACTED}`],
    ['csrf_token=zzz', `csrf_token=${REDACTED}`],
    ['password=hunter2 failed', `password=${REDACTED} failed`],
    ['client_secret=s3cr3t', `client_secret=${REDACTED}`],
    ['sessionid=42', `sessionid=${REDACTED}`],
    ['X-API-KEY=abc', `X-API-KEY=${REDACTED}`],
  ])('hides the parameter in %j', (text, expected) => {
    expect(redactSecrets(text)).toBe(expected);
  });

  it.each([
    [
      '{"password":"hunter2","user":"ann"}',
      `{"password":"${REDACTED}","user":"ann"}`,
    ],
    ["{'token': 'a\\'b'}", `{'token': '${REDACTED}'}`],
    ['{"userPassword": "x"}', `{"userPassword": "${REDACTED}"}`],
    ['{token: abc123, page: 2}', `{token: ${REDACTED}, page: 2}`],
    // The console serializer's shape for logged objects.
    [
      '{orderId: 1042, token: "demo-secret-123"}',
      `{orderId: 1042, token: "${REDACTED}"}`,
    ],
    [
      "{password: 'a\\'b', user: 'ann'}",
      `{password: '${REDACTED}', user: 'ann'}`,
    ],
    ['{apiKey: "x y z"}', `{apiKey: "${REDACTED}"}`],
    ['secret: s3cr3t', `secret: ${REDACTED}`],
  ])('hides the field in %j', (text, expected) => {
    expect(redactSecrets(text)).toBe(expected);
  });

  it.each([
    [
      'Contact ann.lee+test@shop.example.com now',
      `Contact ${REDACTED_EMAIL} now`,
    ],
    ['user@mail.co.rw', REDACTED_EMAIL],
    ['a@b.io and c@d.org', `${REDACTED_EMAIL} and ${REDACTED_EMAIL}`],
  ])('hides the email in %j', (text, expected) => {
    expect(redactSecrets(text)).toBe(expected);
  });

  it.each([
    'TypeError: Cannot read properties of undefined (reading "total")',
    'at Cart.save (https://shop.example/app.js:10:5)',
    'author=Ann',
    'tokens: 5 left',
    'Failed to load resource: 404',
    'npm i @scope/pkg@1.2.3',
    'The auth flow failed',
  ])('leaves ordinary text alone: %j', (text) => {
    expect(redactSecrets(text)).toBe(text);
  });

  it('leaves quoted values of ordinary keys alone', () => {
    const text = '{orderId: 1042, status: "failed", tokens_left: 3}';
    expect(redactSecrets(text)).toBe(text);
  });

  it('does not change already redacted text', () => {
    const once = redactSecrets(
      `Authorization: Bearer abc token=x {"password":"y"} ${JWT} a@b.io`,
    );
    expect(redactSecrets(once)).toBe(once);
    expect(once).not.toMatch(/abc|token=x|"y"|eyJ|a@b\.io/);
  });

  it('stays fast on long hostile input', () => {
    const start = performance.now();
    redactSecrets(`${'a_'.repeat(10_000)}=`);
    redactSecrets(`"${'token'.repeat(2000)}":"${'x'.repeat(5000)}`);
    redactSecrets('a.'.repeat(10_000));
    redactSecrets(`${'x'.repeat(20_000)}@`);
    expect(performance.now() - start).toBeLessThan(200);
  });
});
