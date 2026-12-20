import { defineConfig, devices } from '@playwright/test'

// CI builds and serves the local static app. E2E_DEV_SERVER=1 selects Vite dev.
// Only set E2E_BASE_URL for an explicitly requested external or pre-started test site.
const baseURL = process.env.E2E_BASE_URL || 'http://localhost:3000'
const useDevServer = process.env.E2E_DEV_SERVER === '1'

export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  // Keep local screenshot runs serial to avoid competing for browser resources.
  workers: process.env.CI ? undefined : 1,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI
    ? [['html', { open: 'never' }], ['github']]
    : [['list']],
  use: {
    baseURL,
    launchOptions: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH
      ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH }
      : {},
    // Every failure keeps a trace and a video; every run keeps its screenshots.
    trace: 'retain-on-failure',
    video: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] }, testIgnore: /screenshots\.spec\.ts/ },
    // Checks the folder the run above wrote, so it depends on it having finished.
    { name: 'screenshot-flow', use: { ...devices['Desktop Chrome'] }, testMatch: /screenshots\.spec\.ts/, dependencies: ['chromium'] },
  ],
  webServer: process.env.E2E_BASE_URL
    ? undefined
    : {
        // React development replay can manufacture a second landing/session
        // handoff that production never performs. Release acceptance therefore
        // defaults to the artifact that ships; dev mode remains an explicit opt-in.
        command: useDevServer ? 'npm run dev' : 'npm run build && npm start',
        url: 'http://localhost:3000',
        reuseExistingServer: useDevServer,
        timeout: 180_000,
      },
})
