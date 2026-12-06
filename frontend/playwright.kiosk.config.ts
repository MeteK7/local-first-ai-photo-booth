import { defineConfig } from '@playwright/test';
import config from './playwright.config';

export default defineConfig({
  ...config,
  testMatch: ['kiosk.spec.ts', 'camera-settings.spec.ts', 'developer-mode.spec.ts', 'qr-downloads.spec.ts', 'editor-layout.spec.ts', 'multi-photo-grid.spec.ts', 'ai-colour-room.spec.ts'],
  workers: 2,
  use: { ...config.use, baseURL: 'http://127.0.0.1:8022' },
  webServer: { command: 'node e2e/serve-qr-preview.cjs', url: 'http://127.0.0.1:8022', reuseExistingServer: false },
});
