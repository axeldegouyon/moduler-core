import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";

export type { ThemeContent } from "./theme-content.js";

/**
 * List the themes of a store.
 *
 * @param root The root of the store.
 * @returns The names of the folders of `themes/` that hold one, in alphabetical order.
 */
export function listThemes(root: string): string[] {
  const directory = join(root, "themes");
  if (!existsSync(directory)) return [];
  return readdirSync(directory)
    .filter((name) => existsSync(join(directory, name, "index.ts")))
    .sort();
}

/**
 * Find a theme of a store.
 *
 * @param root The root of the store.
 * @param name Its name.
 * @returns Its folder.
 * @throws {Error} If `themes/` does not have it; the message lists those it has.
 */
export function themeFolder(root: string, name: string): string {
  const themes = listThemes(root);
  if (!themes.includes(name)) {
    const known = themes.length > 0 ? themes.join(", ") : "none";
    throw new Error(`The store uses the theme "${name}", but themes/ has: ${known}`);
  }
  return join(root, "themes", name);
}
