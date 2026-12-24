import { configDefaults, defineConfig } from 'vitest/config';
import { WxtVitest } from 'wxt/testing/vitest-plugin';

export default defineConfig({
  plugins: [WxtVitest()],
  test: {
    // Playwright runs these against the built extension: `pnpm e2e`.
    exclude: [...configDefaults.exclude, 'e2e/**'],
  },
});
