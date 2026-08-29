import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: './app',
  testMatch: '**/*.test.e2e.ts',
  webServer: {
    command: 'PORT=44100 bun run dev',
    url: 'http://localhost:44100',
    reuseExistingServer: true,
  },
  use: { viewport: { width: 1440, height: 1000 } },
})
