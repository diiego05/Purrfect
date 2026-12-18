import { defineConfig } from '@playwright/test';

const baseURL = 'http://127.0.0.1:4188';
export default defineConfig({
  testDir: './e2e',
  testMatch: '**/*.pw.ts',
  workers: 3,
  fullyParallel: true,
  reporter: [['list'], ['html', { open: 'never' }]],
  metadata: { scope: 'Purrfect · UI và phân quyền · API giả lập', baseURL },
  use: {
    baseURL,
    viewport: { width: 1600, height: 1050 },
    locale: 'vi-VN',
    serviceWorkers: 'block',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects:
    process.platform === 'win32'
      ? [{ name: 'Edge', use: { channel: 'msedge' } }]
      : [{ name: 'Chromium', use: { browserName: 'chromium' } }],
  webServer: {
    command:
      'npm run preview -- --outDir dist/e2e --host 127.0.0.1 --port 4188 --strictPort',
    url: baseURL,
  },
});
