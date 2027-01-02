import { defineConfig } from "@playwright/test";

const live = process.env.FITCONNECT_LIVE_CLOUDFLARE === "1";

export default defineConfig({
  testDir: "./tests/e2e",
  testMatch: live ? "**/*.live.spec.ts" : ["**/assessment-photos.spec.ts", "**/training-setup.spec.ts", "**/exercise-lookup.spec.ts"],
  workers: 1,
  timeout: 60_000,
  use: {
    baseURL: live ? (process.env.FITCONNECT_LIVE_WEB_ORIGIN ?? "http://127.0.0.1:3000") : "http://127.0.0.1:3300",
    channel: process.env.FITCONNECT_PLAYWRIGHT_CHANNEL,
  },
  webServer: live ? undefined : {
    command: "node tests/support/photo-stack.mjs",
    url: "http://127.0.0.1:3300/assessments",
    reuseExistingServer: false,
    timeout: 140_000,
    gracefulShutdown: { signal: "SIGTERM", timeout: 15_000 },
  },
});
