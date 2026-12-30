import { basename, join, resolve } from "node:path";
import { defineConfig } from "vitest/config";

/** The features work with the same copy of the core as the store of the tests: its source. */
const core = join(import.meta.dirname, "../packages/core/src");
/** What the features import goes through it, so it is a source too: the built one has its own core. */
const sdk = join(import.meta.dirname, "../packages/sdk/src");
/** The theme to check: Linen, or the one of the folder that `THEME` names. */
const theme = process.env.THEME
  ? resolve(process.env.INIT_CWD ?? process.cwd(), process.env.THEME)
  : join(import.meta.dirname, "../packages/theme-linen");
/** What draws the shop in a browser of the tests. */
const screens = {
  resolve: { dedupe: ["react", "react-dom", "next", "@moduler/storefront"] },
  oxc: { jsx: { runtime: "automatic" as const } },
};
const browser = {
  setupFiles: ["support/screens.ts"],
  environment: "jsdom" as const,
  environmentOptions: { jsdom: { url: "http://localhost:3000/en" } },
  // Next's own files use imports that only a bundler resolves.
  server: { deps: { inline: [/next/, /@moduler/] } },
};

export default defineConfig({
  test: {
    projects: [
      {
        resolve: {
          alias: [
            { find: "@moduler/sdk/feature", replacement: join(sdk, "feature.ts") },
            { find: "@moduler/core/module", replacement: join(core, "module.ts") },
            { find: "@moduler/core", replacement: join(core, "index.ts") },
          ],
        },
        test: {
          name: "store",
          include: [
            ...["store/**/*.test.ts", "contracts/**/*.test.ts", "browser/**/*.test.ts"],
            "texts/**/*.test.ts",
          ],
          // A test that opens a store creates a database of its own.
          testTimeout: 30_000,
          hookTimeout: 60_000,
        },
      },
      {
        ...screens,
        test: { ...browser, name: "shop", include: ["shop/**/*.test.tsx"] },
      },
      {
        ...screens,
        // The theme of a store is outside of this repository.
        server: { fs: { allow: [join(import.meta.dirname, ".."), theme] } },
        test: {
          ...browser,
          name: "theme",
          include: ["theme/**/*.test.{ts,tsx}"],
          provide: { themes: [{ name: basename(theme).replace(/^theme-/, ""), folder: theme }] },
        },
      },
    ],
  },
});
