import { defineConfig } from '@playwright/test';
import standard from './playwright.config';
if (!process.env.PURR_REAL) throw Error('Use npm run test:real');
export default defineConfig({
  ...standard,
  webServer: undefined,
  workers: 3,
  timeout: 45000,
  outputDir: 'reports/real/results',
  metadata: {
    scope: 'Purrfect · API Express thật · MongoDB thử nghiệm cục bộ',
  },
  use: { ...standard.use, trace: 'off' },
  reporter: [
    ['list'],
    ['html', { outputFolder: 'reports/real/playwright-report', open: 'never' }],
    ['json', { outputFile: 'reports/real/results.json' }],
  ],
});
