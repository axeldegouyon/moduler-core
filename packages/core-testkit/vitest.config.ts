import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["tests/**/*.test.ts"],
    // A test that opens a store creates a database of its own.
    testTimeout: 30_000,
    hookTimeout: 60_000,
  },
});
