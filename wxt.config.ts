import { defineConfig } from 'wxt';

// See https://wxt.dev/api/reference/wxt/interfaces/inlineconfig.html
export default defineConfig({
  modules: ['@wxt-dev/module-react'],
  manifest: {
    name: 'Bug Reporter',
    description: 'Report bugs with a screenshot and technical details.',
    permissions: ['activeTab', 'scripting', 'storage'],
  },
});
