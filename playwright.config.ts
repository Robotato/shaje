import { defineConfig, devices } from '@playwright/test';

const PORT = 4317;

// Tests run against the built site, because workers and the AudioWorklet load differently in development.
export default defineConfig({
  testDir: 'tests/browser',
  fullyParallel: true,
  workers: 4,
  forbidOnly: !!process.env.CI,
  use: { baseURL: `http://localhost:${PORT}`, trace: process.env.CI ? 'retain-on-failure' : 'off' },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'] } },
    { name: 'phone', use: { ...devices['Pixel 7'] } },
  ],
  webServer: { command: `npm run build && npx vite preview --bypass-lock --port ${PORT} --strictPort`, port: PORT, reuseExistingServer: !process.env.CI },
});
