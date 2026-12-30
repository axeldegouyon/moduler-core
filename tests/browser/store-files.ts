import { existsSync, readFileSync } from "node:fs";
import { parseEnv } from "node:util";

/**
 * Read a file of variables.
 *
 * @param file The file.
 * @returns Its variables; none when it does not exist.
 */
export function readEnvFile(file: string): Record<string, string> {
  if (!existsSync(file)) return {};
  return parseEnv(readFileSync(file, "utf8")) as Record<string, string>;
}
