import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './e2e-live',
  timeout: 30_000,
  expect: {
    timeout: 10_000,
  },
  fullyParallel: false,
  retries: 1,
  workers: 1,
  reporter: process.env.CI ? [['github'], ['list']] : [['list']],
  use: {
    baseURL: (process.env.LIVE_BASE_URL || 'https://vulpiareasistencias.vercel.app').replace(/\/+$/, ''),
    trace: 'on-first-retry',
    locale: 'es-AR',
    timezoneId: 'America/Argentina/Buenos_Aires',
  },
  projects: [
    {
      name: 'mobile-chromium-live',
      use: {
        viewport: { width: 430, height: 932 },
        hasTouch: true,
        isMobile: true,
      },
    },
  ],
});
