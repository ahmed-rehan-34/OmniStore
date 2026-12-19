import { defineConfig } from "@playwright/test";
import { loadEnvFile } from "node:process";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { tmpdir } from "node:os";

const root = fileURLToPath(new URL("../../", import.meta.url));
loadEnvFile(join(root, ".env"));
for (const name of [
  "SUPABASE_URL",
  "SUPABASE_ANON_KEY",
  "SUPABASE_SERVICE_ROLE_KEY",
  "MINIO_ACCESS_KEY",
  "MINIO_SECRET_KEY",
  "MINIO_BUCKET",
  "PLACEMENT_SERVICE_KEY",
]) {
  if (!process.env[name])
    throw new Error(
      `Live integration requires ${name} in the ignored root .env.`,
    );
}
if (
  process.env.STORAGE_MODE !== "local" ||
  !/^http:\/\/(localhost|127\.0\.0\.1):9000\/?$/.test(
    process.env.MINIO_ENDPOINT || "",
  )
) {
  throw new Error(
    "Live integration tests require local MinIO on port 9000. Cloud buckets are not used.",
  );
}

export default defineConfig({
  testDir: "./integration",
  // Keep browser download artifacts outside Vercel's workspace file watcher.
  outputDir: join(tmpdir(), "omnistore-live-integration-results"),
  workers: 1,
  timeout: 180_000,
  expect: { timeout: 20_000 },
  use: {
    baseURL: "http://127.0.0.1:5175",
    browserName: "chromium",
    channel: process.env.PLAYWRIGHT_CHANNEL || undefined,
    trace: "off",
    screenshot: "only-on-failure",
  },
  webServer: [
    {
      command: "npm run dev:api",
      cwd: root,
      url: "http://127.0.0.1:3000/api/vault/health",
      timeout: 120_000,
      reuseExistingServer: false,
    },
    {
      command: "npm run dev -- --port 5175 --bypass-lock",
      url: "http://127.0.0.1:5175",
      reuseExistingServer: false,
      env: {
        VITE_SUPABASE_URL: process.env.SUPABASE_URL!,
        VITE_SUPABASE_ANON_KEY: process.env.SUPABASE_ANON_KEY!,
      },
    },
  ],
});
