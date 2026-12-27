import { existsSync, readdirSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import {
  type InstalledModule,
  type ModuleDefinition,
  moduleFolder,
  MODULES_FOLDER,
  type ModuleServer,
} from "@modulerjs/config";

/**
 * Read the modules of a store: the files `src/index.ts` and `src/server.ts` of each folder of
 * `local/modules/`. The storefront reads `src/browser.ts` by itself.
 *
 * @param root The root of the store.
 * @returns The modules, in the alphabetical order of their folders.
 * @throws {Error} If a folder is not a module, or does not have the name of its module.
 */
export function loadModules(root: string): InstalledModule[] {
  const directory = join(root, MODULES_FOLDER);
  if (!existsSync(directory)) return [];
  const folders = readdirSync(directory).filter((name) =>
    existsSync(join(directory, name, "package.json")),
  );
  return folders.sort().map((name) => loadModule(directory, name));
}

/** @param directory The folder of the modules. @param name One. @returns The module. */
function loadModule(directory: string, name: string): InstalledModule {
  const source = join(directory, name, "src");
  const definition = defaultOf(join(source, "index.ts")) as ModuleDefinition | undefined;
  if (!definition?.family || !definition.settings) {
    throw new Error(
      `${MODULES_FOLDER}/${name} needs src/index.ts, with the result of defineModule by default`,
    );
  }
  const folder = moduleFolder(definition);
  // The storefront finds the browser part of a module by the name of its folder.
  if (name !== folder) throw new Error(`${MODULES_FOLDER}/${name} must be named ${folder}`);
  const create = defaultOf(join(source, "server.ts")) as ModuleServer | undefined;
  return { definition, ...(create && { create }) };
}

/** @param file A file. @returns What it exports by default; nothing when it does not exist. */
function defaultOf(file: string): unknown {
  return existsSync(file)
    ? (createRequire(file)(file) as { default?: unknown }).default
    : undefined;
}
