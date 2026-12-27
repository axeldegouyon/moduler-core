import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";
import { listThemes, THEMES_FOLDER } from "@modulerjs/config/theme";
import { startVitest } from "vitest/node";
import type { ViteUserConfig } from "vitest/config";

declare module "vitest" {
  export interface ProvidedContext {
    /** The themes to check: the name of each one, and its folder. */
    themes: { name: string; folder: string }[];
  }
}

/** What the themes and the checks must share with the store: two copies of React break each other. */
const SHARED = ["react", "react-dom", "next", "@modulerjs/storefront", "@modulerjs/languages"];

/** @param root A theme, or a store. @returns The theme, or every theme of the store. */
function themesOf(root: string): { name: string; folder: string }[] {
  if (existsSync(join(root, "theme.css")))
    return [{ name: basename(root).replace(/^theme-/, ""), folder: root }];
  return listThemes(root).map((name) => ({ name, folder: join(root, THEMES_FOLDER, name) }));
}

/**
 * Run the checks on a theme, or on every theme of a store, and show their result in the terminal.
 *
 * @param folder The theme, or the root of the store, with its packages installed.
 * @returns Whether every theme passes.
 * @throws {Error} If there is no theme.
 */
export async function checkThemes(folder: string): Promise<boolean> {
  const root = resolve(folder);
  const themes = themesOf(root);
  if (themes.length === 0) throw new Error(`No theme in ${join(root, THEMES_FOLDER)}`);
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
      provide: { themes },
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
