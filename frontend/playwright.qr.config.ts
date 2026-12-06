import { defineConfig } from '@playwright/test';
import config from './playwright.config';

export default defineConfig({
  ...config, testMatch: 'qr-downloads.spec.ts', workers: 1,
  use: { ...config.use, baseURL: 'http://127.0.0.1:8022' },
  webServer: { command: 'node e2e/serve-qr-preview.cjs', url: 'http://127.0.0.1:8022', reuseExistingServer: false },
});
