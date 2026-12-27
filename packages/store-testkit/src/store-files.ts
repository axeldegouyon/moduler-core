import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { parseEnv } from "node:util";
import { type IntegrationDefinition, storeVariables } from "@modulerjs/config";

/**
 * Read a `.env` file.
 *
 * @param file The file.
 * @returns Its variables; none when it does not exist.
 */
export function readEnvFile(file: string): Record<string, string> {
  if (!existsSync(file)) return {};
  return parseEnv(readFileSync(file, "utf8")) as Record<string, string>;
}

/**
 * Compare what the services of a store can read with what its files offer: `.env.example`, which
 * explains each variable, and `infra/settings.yaml`, which gives them to the containers.
 *
 * @param root The root of the store.
 * @param integrations The services of the store.
 * @returns A line for each variable that a file does not have.
 */
export function missingVariables(
  root: string,
  integrations: readonly IntegrationDefinition[],
): string[] {
  const files = {
    ".env.example": /^#? ?(STORE_[A-Z0-9_]+)=/gm,
    "infra/settings.yaml": /^ +(STORE_[A-Z0-9_]+):/gm,
  };
  return Object.entries(files).flatMap(([file, pattern]) => {
    const text = readFileSync(join(root, file), "utf8");
    const listed = new Set([...text.matchAll(pattern)].map((match) => match[1]));
    return storeVariables(integrations)
      .filter(({ name }) => !listed.has(name))
      .map(({ name }) => `${file} does not have ${name}`);
  });
}

/** @param root The root of the store. @returns The services that `store/integrations.ts` lists. */
export async function readIntegrations(root: string): Promise<readonly IntegrationDefinition[]> {
  const file = pathToFileURL(join(root, "store/integrations.ts")).href;
  return ((await import(file)) as { integrations: readonly IntegrationDefinition[] }).integrations;
}
