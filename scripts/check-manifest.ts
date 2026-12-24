/**
 * Fails unless the production build and every Chrome zip are the production
 * build: exactly activeTab, scripting and storage, no host_permissions, and
 * never the end-to-end test build. Run after `pnpm zip`:
 *
 *   pnpm zip && pnpm check:manifest
 */
import { readdir, readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { inflateRawSync } from 'node:zlib';

import { checkProductionManifest } from '../lib/manifest-check.ts';
import { readZipEntries } from '../lib/zip.ts';

const root = resolve(import.meta.dirname, '..');
const output = join(root, '.output');

async function main(): Promise<number> {
  const pkg: unknown = JSON.parse(
    await readFile(join(root, 'package.json'), 'utf8'),
  );
  const version: unknown =
    typeof pkg === 'object' && pkg !== null
      ? Reflect.get(pkg, 'version')
      : undefined;
  if (typeof version !== 'string') {
    console.error('package.json has no version.');
    return 1;
  }

  const results: { source: string; problems: string[] }[] = [];

  // 1. The unpacked production build.
  const folder = join(output, 'chrome-mv3', 'manifest.json');
  try {
    const manifest: unknown = JSON.parse(await readFile(folder, 'utf8'));
    results.push({
      source: '.output/chrome-mv3/manifest.json',
      problems: checkProductionManifest(manifest, version),
    });
  } catch {
    results.push({
      source: '.output/chrome-mv3/manifest.json',
      problems: ['Not found or not JSON. Run pnpm zip first.'],
    });
  }

  // 2. Every Chrome zip: what would actually be uploaded or attached.
  const zips = (await readdir(output).catch(() => [])).filter(
    (name) => name.endsWith('.zip') && !name.includes('-sources'),
  );
  if (zips.length === 0) {
    results.push({
      source: '.output/*.zip',
      problems: ['No zip found. Run pnpm zip first.'],
    });
  }
  for (const zip of zips) {
    const problems: string[] = [];
    if (zip.includes('-e2e')) {
      problems.push('This zip was made from the end-to-end test build.');
    }
    try {
      const entries = readZipEntries(
        await readFile(join(output, zip)),
        (data) => inflateRawSync(data),
      );
      const manifest = entries.get('manifest.json');
      if (!manifest) {
        problems.push('manifest.json is missing from the zip root.');
      } else {
        const parsed: unknown = JSON.parse(new TextDecoder().decode(manifest));
        problems.push(...checkProductionManifest(parsed, version));
      }
    } catch (error) {
      problems.push(
        `Could not read the zip: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
    results.push({ source: `.output/${zip}`, problems });
  }

  let failed = false;
  for (const { source, problems } of results) {
    if (problems.length === 0) {
      console.log(`ok    ${source}`);
    } else {
      failed = true;
      console.error(`FAIL  ${source}`);
      for (const problem of problems) {
        console.error(`      - ${problem}`);
      }
    }
  }
  return failed ? 1 : 0;
}

process.exitCode = await main();
