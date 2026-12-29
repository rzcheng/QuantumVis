import { defineConfig } from '@playwright/test';

// a separate port lets isolated checkouts run side by side.
const port = Number(process.env.QUANTUMVIS_WEB_PORT ?? 4174);

export default defineConfig({
  testDir: './tests',
  testIgnore: '**/unit/**',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: 0,
  workers: 2,
  reporter: 'list',
  use: {
    baseURL: `http://127.0.0.1:${port}/QuantumVis/`,
    browserName: 'chromium',
    viewport: { width: 1280, height: 900 },
    trace: 'retain-on-failure',
  },
  webServer: {
    command: `npm run build && npm run preview -- --port ${port}`,
    url: `http://127.0.0.1:${port}/QuantumVis/`,
    reuseExistingServer: false,
  },
});
