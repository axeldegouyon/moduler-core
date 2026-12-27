import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { listThemes } from "@modulerjs/config/theme";
import { startVitest } from "vitest/node";
import type { ViteUserConfig } from "vitest/config";

declare module "vitest" {
  export interface ProvidedContext {
    /** The themes to check: the name of each one, and its folder. */
    themes: { name: string; folder: string }[];
    /** The file with the texts of the store, if there is one. */
    messages: string | null;
  }
}

/** What the themes and the checks must share with the store: two copies of React break each other. */
const SHARED = ["react", "react-dom", "next", "@modulerjs/storefront-kit", "@modulerjs/languages"];

/**
 * Run the checks on every theme of a store, and show their result in the terminal.
 *
 * @param folder The root of the store, with its packages installed.
 * @returns Whether every theme passes.
 * @throws {Error} If the store has no theme.
 */
export async function checkThemes(folder: string): Promise<boolean> {
  const root = resolve(folder);
  const themes = listThemes(root).map((name) => ({ name, folder: join(root, "themes", name) }));
  if (themes.length === 0) throw new Error(`No theme in ${join(root, "themes")}`);
  const messages = join(root, "store", "messages", "index.ts");
  const checks = join(import.meta.dirname, "checks");
  const config: ViteUserConfig = {
    root,
    logLevel: "error",
    // Nothing is written in the store.
    cacheDir: join(tmpdir(), "theme-testkit"),
    // The checks are not in the store.
    server: { fs: { strict: false } },
    resolve: { dedupe: SHARED },
    oxc: { jsx: { runtime: "automatic" } },
    test: {
      dir: checks,
      include: ["**/*.test.js"],
      exclude: [],
      setupFiles: [join(checks, "setup.js")],
      environment: "jsdom",
      environmentOptions: { jsdom: { url: "http://localhost:3000/en" } },
      provide: { themes, messages: existsSync(messages) ? messages : null },
      // Next's own files use imports that only a bundler resolves.
      server: { deps: { inline: [/next/, /@modulerjs/, /theme-testkit/] } },
    },
  };
  const runner = await startVitest("test", [], { config: false, watch: false }, config);
  const { state } = runner;
  const results = state.getFiles().map(({ result }) => result?.state);
  const hasPassed = results.length > 0 && results.every((result) => result === "pass");
  await runner.close();
  return hasPassed && state.getUnhandledErrors().length === 0;
}
