import type { OutdatedPages } from "./integrations.js";

/** The language, the kind of page and its name: nothing is purged by a longer prefix. */
const MAX_DEPTH = 3;
/** Beyond, a page is a mistake or an attack, and its labels would make a huge header. */
const MAX_PATH = 500;

/** The label of every page of the store. */
export const EVERY_PAGE = "/";

/** @param path A page. @returns The label of this page alone. */
const exactly = (path: string) => `=${path}`;

/**
 * List the labels of a page, for a CDN that forgets pages by label: its own, and one for each
 * beginning of its address.
 *
 * @param path The page, such as `/en/products/lamp`.
 * @returns The labels, such as `/`, `=/en/products/lamp`, `/en`, `/en/products`.
 */
export function labelsOf(path: string): string[] {
  if (path.length > MAX_PATH) return [EVERY_PAGE];
  const parts = path.split("/").filter(Boolean).slice(0, MAX_DEPTH);
  const prefixes = parts.map((_part, index) => `/${parts.slice(0, index + 1).join("/")}`);
  return [EVERY_PAGE, exactly(path), ...prefixes];
}

/**
 * List the labels of the pages to forget.
 *
 * @param pages The pages, or all those of the store.
 * @returns The labels that `labelsOf` gave to these pages.
 */
export function labelsToForget(pages: OutdatedPages | "all"): string[] {
  if (pages === "all") return [EVERY_PAGE];
  return [...new Set([...pages.paths.map(exactly), ...pages.prefixes])];
}
