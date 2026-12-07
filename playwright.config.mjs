// Playwright 端到端配置（07 §1、04 §7）：使用本机 Edge，Pixel 7 视口。
import { defineConfig, devices } from '@playwright/test';

const PORT = 8080;

export default defineConfig({
  testDir: 'tests/e2e',
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: 0,
  // 所有用例共享同一本地服务器与同源 IndexedDB / Service Worker，串行运行以避免跨文件互相干扰
  workers: 1,
  reporter: 'list',
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: 'off',
  },
  projects: [
    {
      name: 'edge-pixel7',
      use: { ...devices['Pixel 7'], channel: 'msedge' },
    },
  ],
  webServer: {
    command: 'node tests/serve.mjs',
    url: `http://localhost:${PORT}/tavr/`,
    reuseExistingServer: !process.env.CI,
    env: { PORT: String(PORT) },
  },
});
