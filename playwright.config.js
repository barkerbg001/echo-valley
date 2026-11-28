import { defineConfig, devices } from '@playwright/test';

// End-to-end tests run against the production build (vite preview).
export default defineConfig({
  testDir: './e2e',
  timeout: 600000,
  expect: { timeout: 20000 },
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  outputDir: 'test-results',
  use: {
    baseURL: 'http://localhost:4173',
    channel: 'chrome', // use the locally installed Google Chrome
    actionTimeout: 60000, // also bounds waitForFunction calls that don't set their own
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    launchOptions: { args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] },
  },
  webServer: {
    command: 'npm run build && npm run preview',
    url: 'http://localhost:4173',
    reuseExistingServer: true,
    timeout: 180000,
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], channel: 'chrome', viewport: { width: 1920, height: 820 } } }, // wide enough that the map beside the sidebar and docked panel is about 1366 px
    { name: 'phone', use: { ...devices['Pixel 7'], channel: 'chrome' } },
  ],
});
