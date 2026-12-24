/**
 * Checks that a built manifest is the production one, so the end-to-end test
 * build (with `<all_urls>` host access) can never be shipped by mistake.
 * Imported by wxt.config.ts and scripts/check-manifest.ts, so it uses
 * relative imports only and no browser APIs.
 */

/** Build mode of the end-to-end test build. */
export const E2E_MODE = 'e2e';
/** The test build's name, shown in chrome://extensions. */
export const E2E_BUILD_NAME = 'Bug Reporter (E2E test build)';

export const PRODUCTION_NAME = 'Bug Reporter';
export const PRODUCTION_PERMISSIONS = ['activeTab', 'scripting', 'storage'];
export const OPTIONAL_HOST_PERMISSIONS = ['https://*/*', 'http://*/*'];

/**
 * Returns every problem found; an empty list means the manifest is the
 * production one. `expectedVersion` is package.json's version.
 */
export function checkProductionManifest(
  manifest: unknown,
  expectedVersion: string,
): string[] {
  if (typeof manifest !== 'object' || manifest === null) {
    return ['The manifest is not a JSON object.'];
  }
  const field = (name: string): unknown => Reflect.get(manifest, name);
  const problems: string[] = [];

  if (field('name') !== PRODUCTION_NAME) {
    problems.push(
      field('name') === E2E_BUILD_NAME
        ? 'This is the end-to-end test build, not the production build.'
        : `The name must be "${PRODUCTION_NAME}".`,
    );
  }
  if (field('version') !== expectedVersion) {
    problems.push(
      `The version must be ${expectedVersion} (package.json), not ${String(field('version'))}.`,
    );
  }
  if (!sameList(field('permissions'), PRODUCTION_PERMISSIONS)) {
    problems.push(
      `permissions must be exactly ${PRODUCTION_PERMISSIONS.join(', ')}.`,
    );
  }
  if (field('host_permissions') !== undefined) {
    problems.push('host_permissions must not be present.');
  }
  if (
    !sameList(field('optional_host_permissions'), OPTIONAL_HOST_PERMISSIONS)
  ) {
    problems.push(
      `optional_host_permissions must be exactly ${OPTIONAL_HOST_PERMISSIONS.join(', ')}.`,
    );
  }
  if (field('content_scripts') !== undefined) {
    problems.push(
      'content_scripts must not be present: scripts are registered per site at runtime.',
    );
  }
  if (JSON.stringify(manifest).includes('<all_urls>')) {
    problems.push('The manifest must not mention <all_urls>.');
  }
  return problems;
}

/** Same strings, ignoring order, with no duplicates or extras. */
function sameList(value: unknown, expected: readonly string[]): boolean {
  if (!Array.isArray(value) || value.length !== expected.length) {
    return false;
  }
  const items: unknown[] = value;
  return (
    new Set(items).size === items.length &&
    expected.every((item) => items.includes(item))
  );
}
