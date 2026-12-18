import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './sandbox',
  testMatch: '**/*.pw.ts',
  timeout: 90000,
  workers: 1,
  outputDir: 'test-results/sandbox',
  reporter: [
    ['list'],
    ['html', { outputFolder: 'sandbox/playwright-report', open: 'never' }],
  ],
  use: {
    channel: process.platform === 'win32' ? 'msedge' : undefined,
    trace: 'off',
    video: 'off',
    serviceWorkers: 'block',
  },
});
