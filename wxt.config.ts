import { defineConfig } from 'wxt';

import {
  E2E_BUILD_NAME,
  E2E_MODE,
  OPTIONAL_HOST_PERMISSIONS,
  PRODUCTION_NAME,
  PRODUCTION_PERMISSIONS,
} from './lib/manifest-check.ts';

// `wxt build --mode e2e` is the end-to-end test build. WXT writes it to
// `.output/chrome-mv3-e2e`, never to the production folder.

// See https://wxt.dev/api/reference/wxt/interfaces/inlineconfig.html
export default defineConfig({
  modules: ['@wxt-dev/module-react'],
  manifest: ({ mode }) => ({
    name: mode === E2E_MODE ? E2E_BUILD_NAME : PRODUCTION_NAME,
    description: 'Report bugs with a screenshot and technical details.',
    permissions: PRODUCTION_PERMISSIONS,
    // Console recording asks for one site at a time, at runtime, from the
    // popup. Nothing is granted at install. Broad grants are never used to
    // register scripts (see lib/recording.ts).
    optional_host_permissions: OPTIONAL_HOST_PERMISSIONS,
    // Test build only. Automation cannot click the toolbar button, so it
    // cannot grant activeTab, and Chrome refuses tabs.captureVisibleTab with
    // a single-site host permission ("Either the '<all_urls>' or 'activeTab'
    // permission is required"). scripts/check-manifest.ts fails if this ever
    // reaches the production build or its zip.
    ...(mode === E2E_MODE ? { host_permissions: ['<all_urls>'] } : {}),
  }),
});
