import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import {
  test as base,
  type BrowserContext,
  type Page,
  type Worker,
} from '@playwright/test';

const ROOT = resolve(import.meta.dirname, '..');

/** The test build: `wxt build --mode e2e`. Never the production folder. */
export const EXTENSION_PATH = join(ROOT, '.output', 'chrome-mv3-e2e');

/**
 * GitHub is never contacted: the browser cannot resolve its host names, so
 * the issue tab fails to load and the test reads the URL it was opened with.
 * (Playwright's request routing does not catch the first navigation of a tab
 * that the extension opens itself.)
 */
const BLOCK_GITHUB =
  '--host-resolver-rules=MAP github.com ~NOTFOUND, MAP *.github.com ~NOTFOUND';

interface TestFixtures {
  context: BrowserContext;
  /** Base URL of the demo page, such as http://127.0.0.1:51234/. */
  demoUrl: string;
  serviceWorker: Worker;
  extensionId: string;
}

/** The demo server started with each browser context. */
const demoUrls = new WeakMap<BrowserContext, string>();

export const test = base.extend<TestFixtures>({
  context: async ({ playwright, headless }, provide, testInfo) => {
    const server = await startDemoServer();
    const userDataDir = await mkdtemp(join(tmpdir(), 'bug-reporter-e2e-'));
    // The "chromium" channel is Playwright's own Chromium, which still
    // accepts these flags and runs extensions in headless mode.
    const context = await playwright.chromium.launchPersistentContext(
      userDataDir,
      {
        channel: 'chromium',
        headless,
        viewport: { width: 1280, height: 800 },
        args: [
          `--disable-extensions-except=${EXTENSION_PATH}`,
          `--load-extension=${EXTENSION_PATH}`,
          BLOCK_GITHUB,
        ],
      },
    );
    await context.tracing.start({
      screenshots: true,
      snapshots: true,
      sources: true,
    });

    demoUrls.set(context, server.url);
    await provide(context);

    const failed = testInfo.status !== testInfo.expectedStatus;
    if (failed) {
      await saveScreenshots(
        context.pages(),
        testInfo.outputPath.bind(testInfo),
      );
      const tracePath = testInfo.outputPath('trace.zip');
      await context.tracing.stop({ path: tracePath });
      await testInfo.attach('trace', {
        path: tracePath,
        contentType: 'application/zip',
      });
    } else {
      await context.tracing.stop();
    }
    await context.close();
    await server.close();
    await rm(userDataDir, { recursive: true, force: true });
  },

  demoUrl: async ({ context }, provide) => {
    const url = demoUrls.get(context);
    if (url === undefined) {
      throw new Error('The demo server did not start.');
    }
    await provide(url);
  },

  serviceWorker: async ({ context }, provide) => {
    let [worker] = context.serviceWorkers();
    worker ??= await context.waitForEvent('serviceworker');
    await provide(worker);
  },

  extensionId: async ({ serviceWorker }, provide) => {
    // chrome-extension://<id>/background.js
    const id = new URL(serviceWorker.url()).host;
    await provide(id);
  },
});

export const expect = test.expect;

/** Serves demo/index.html on 127.0.0.1 and nothing else. */
async function startDemoServer(): Promise<{
  url: string;
  close: () => Promise<void>;
}> {
  const html = await readFile(join(ROOT, 'demo', 'index.html'));
  const server = createServer((request, response) => {
    if (request.url === '/' || request.url === '/index.html') {
      response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      response.end(html);
      return;
    }
    response.writeHead(404, { 'Content-Type': 'text/plain' });
    response.end('Not found');
  });
  const port = await listen(server);
  return {
    url: `http://127.0.0.1:${port}/`,
    close: () =>
      new Promise<void>((done) => {
        server.close(() => {
          done();
        });
      }),
  };
}

function listen(server: Server): Promise<number> {
  return new Promise((done, fail) => {
    server.once('error', fail);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      if (address === null || typeof address === 'string') {
        fail(new Error('The demo server has no port.'));
        return;
      }
      const info: AddressInfo = address;
      done(info.port);
    });
  });
}

async function saveScreenshots(
  pages: Page[],
  outputPath: (...segments: string[]) => string,
): Promise<void> {
  for (const [index, page] of pages.entries()) {
    await page
      .screenshot({ path: outputPath(`page-${index}.png`), fullPage: true })
      .catch(() => undefined);
  }
}
