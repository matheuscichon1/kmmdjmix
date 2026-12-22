import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: 'e2e',
  // Audio runs in real time: parallel browsers would starve each other.
  workers: 1,
  use: { baseURL: 'http://localhost:5199', actionTimeout: 10_000 },
  webServer: [
    {
      command: 'npx vite --port 5199 --strictPort',
      url: 'http://localhost:5199',
      reuseExistingServer: false,
    },
    {
      // What people get, in a subfolder as some hosts serve it.
      command:
        'npx vite build --base ./ --outDir test-results/built/app --emptyOutDir && npx vite preview --outDir test-results/built --port 5198 --strictPort',
      url: 'http://localhost:5198/app/index.html',
      reuseExistingServer: false,
    },
  ],
})
