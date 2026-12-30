import { defineConfig, devices } from "@playwright/test";
import { tmpdir } from "node:os";
import { join } from "node:path";

export default defineConfig({
  testDir: join(import.meta.dirname, "checks"),
  testMatch: "*.spec.ts",
  // Traces of what failed; nothing is written in the store.
  outputDir: process.env.TEST_RESULTS ?? join(tmpdir(), "moduler-tests", "results"),
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  workers: 4,
  timeout: 45_000,
  reporter: "list",
  use: {
    baseURL: process.env.STORE_URL,
    locale: "en-GB",
    trace: "retain-on-failure",
    actionTimeout: 10_000,
  },
  projects: [
    { name: "desktop", use: devices["Desktop Chrome"], testIgnore: /performance/ },
    { name: "mobile", use: devices["Pixel 7"], testIgnore: /performance|admin/ },
    // Measured alone, once the others are done, so that they do not slow the pages down.
    { name: "performance", testMatch: "performance.spec.ts", dependencies: ["desktop", "mobile"] },
  ],
});
