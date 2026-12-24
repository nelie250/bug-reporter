import { describe, expect, it } from 'vitest';

import {
  checkProductionManifest,
  E2E_BUILD_NAME,
  OPTIONAL_HOST_PERMISSIONS,
  PRODUCTION_NAME,
  PRODUCTION_PERMISSIONS,
} from './manifest-check.ts';

function production(change: Record<string, unknown> = {}) {
  return {
    manifest_version: 3,
    name: PRODUCTION_NAME,
    version: '1.0.0',
    permissions: [...PRODUCTION_PERMISSIONS],
    optional_host_permissions: [...OPTIONAL_HOST_PERMISSIONS],
    background: { service_worker: 'background.js' },
    ...change,
  };
}

describe('checkProductionManifest', () => {
  it('accepts the production manifest', () => {
    expect(checkProductionManifest(production(), '1.0.0')).toEqual([]);
  });

  it('accepts the permissions in any order', () => {
    expect(
      checkProductionManifest(
        production({ permissions: ['storage', 'activeTab', 'scripting'] }),
        '1.0.0',
      ),
    ).toEqual([]);
  });

  it('rejects the end-to-end test build', () => {
    const problems = checkProductionManifest(
      production({ name: E2E_BUILD_NAME, host_permissions: ['<all_urls>'] }),
      '1.0.0',
    );
    expect(problems).toContain(
      'This is the end-to-end test build, not the production build.',
    );
    expect(problems).toContain('host_permissions must not be present.');
    expect(problems).toContain('The manifest must not mention <all_urls>.');
  });

  it.each([
    ['an extra permission', ['activeTab', 'scripting', 'storage', 'tabs']],
    ['a missing permission', ['activeTab', 'scripting']],
    ['a duplicate', ['activeTab', 'scripting', 'scripting']],
    ['no list', undefined],
  ])('rejects %s', (_name, permissions) => {
    expect(
      checkProductionManifest(production({ permissions }), '1.0.0'),
    ).toEqual(['permissions must be exactly activeTab, scripting, storage.']);
  });

  it.each([[[]], [['http://127.0.0.1/*']]])(
    'rejects host_permissions %j, even empty',
    (hosts) => {
      expect(
        checkProductionManifest(
          production({ host_permissions: hosts }),
          '1.0.0',
        ),
      ).toContain('host_permissions must not be present.');
    },
  );

  it('rejects <all_urls> anywhere', () => {
    expect(
      checkProductionManifest(
        production({ optional_host_permissions: ['<all_urls>'] }),
        '1.0.0',
      ),
    ).toEqual([
      'optional_host_permissions must be exactly https://*/*, http://*/*.',
      'The manifest must not mention <all_urls>.',
    ]);
  });

  it('rejects declared content scripts', () => {
    expect(
      checkProductionManifest(
        production({ content_scripts: [{ matches: ['https://*/*'] }] }),
        '1.0.0',
      ),
    ).toHaveLength(1);
  });

  it('rejects a version that does not match package.json', () => {
    expect(checkProductionManifest(production(), '1.0.1')).toEqual([
      'The version must be 1.0.1 (package.json), not 1.0.0.',
    ]);
  });

  it.each([null, 'manifest', 42, undefined])('rejects %j', (value) => {
    expect(checkProductionManifest(value, '1.0.0')).toEqual([
      'The manifest is not a JSON object.',
    ]);
  });
});
