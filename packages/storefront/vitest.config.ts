import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "jsdom",
    environmentOptions: { jsdom: { url: "http://localhost:3000/en" } },
    include: ["src/**/*.test.{ts,tsx}"],
    setupFiles: ["../../tests/support/screens.ts"],
    // Next's own files use imports that only a bundler resolves.
    server: { deps: { inline: [/next/, /@moduler/] } },
    coverage: {
      provider: "v8",
      include: ["src/**/*.{ts,tsx}"],
      exclude: ["src/**/*.test.*", "src/testing/**"],
    },
  },
});
