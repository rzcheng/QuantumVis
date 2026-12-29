import { defineConfig } from '@playwright/test';
import base from './playwright.config';

// compares the browser simulator with the python cpu backend; see tests/crosscheck/.
export default defineConfig({
  ...base,
  testDir: './tests/crosscheck',
  testIgnore: [],
  testMatch: '**/*.crosscheck.ts',
  outputDir: 'test-results/crosscheck',
  timeout: 60_000,
  // hundreds of steps per test would make a trace larger than it is useful.
  use: { ...base.use, trace: 'off' },
});
