import { existsSync } from "node:fs";
import { createRequire } from "node:module";

/**
 * Read a file that a store has in one of its folders.
 *
 * @param file The whole path of the file.
 * @returns What it exports by default; nothing when it does not exist.
 */
export function defaultOf(file: string): unknown {
  return existsSync(file)
    ? (createRequire(file)(file) as { default?: unknown }).default
    : undefined;
}
