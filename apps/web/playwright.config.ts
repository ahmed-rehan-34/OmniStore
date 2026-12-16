import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./tests",
  fullyParallel: true,
  timeout: 30_000,
  use: {
    baseURL: "http://127.0.0.1:5174",
    browserName: "chromium",
    channel: process.env.PLAYWRIGHT_CHANNEL || undefined,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  webServer: {
    // Allow the isolated test server alongside the interactive app on 5173.
    command: "npm run dev -- --port 5174 --bypass-lock",
    url: "http://127.0.0.1:5174",
    reuseExistingServer: false,
    env: {
      VITE_SUPABASE_URL: "https://omnistore-test.supabase.co",
      VITE_SUPABASE_ANON_KEY: "sb_publishable_test_fixture",
    },
  },
});
