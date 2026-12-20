import { defineConfig, devices } from "@playwright/test";

const PORT = Number(process.env.E2E_PORT ?? 3100);

export default defineConfig({
  testDir: "tests/e2e",
  timeout: 60_000,
  retries: 0,
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: "off",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    command: `npx next start -p ${PORT}`,
    env: { BETTER_AUTH_URL: `http://localhost:${PORT}`, AUTH_RATE_LIMIT: "off", AI_PROVIDER: "sandbox" },
    port: PORT,
    reuseExistingServer: false,
    timeout: 120_000,
  },
});
