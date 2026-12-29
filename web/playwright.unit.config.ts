import { defineConfig } from '@playwright/test';

// pure typescript tests: no browser, server, or build.
export default defineConfig({
  testDir: './tests/unit',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: 0,
  reporter: 'list',
  outputDir: 'test-results/unit',
});
