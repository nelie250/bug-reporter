import { defineConfig } from 'wxt';

// See https://wxt.dev/api/reference/wxt/interfaces/inlineconfig.html
export default defineConfig({
  modules: ['@wxt-dev/module-react'],
  manifest: {
    name: 'Bug Reporter',
    description: 'Report bugs with a screenshot and technical details.',
    permissions: ['activeTab', 'scripting', 'storage'],
    // Console recording asks for one site at a time, at runtime, from the
    // popup. Nothing is granted at install. Broad grants are never used to
    // register scripts (see lib/recording.ts).
    optional_host_permissions: ['https://*/*', 'http://*/*'],
  },
});
