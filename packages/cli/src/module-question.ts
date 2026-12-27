import type { CatalogEntry, Packages } from "./packages.js";
import { isModule, shortName } from "./package-names.js";
import { listOf, type Prompter } from "./prompter.js";

const NAME = "MODULER_MODULES";
const LABEL = "Modules to install (the admin turns them on; others can come later)";

/** @param entry A module. @returns Whether it stands for a real service. */
const isSandbox = ({ name }: CatalogEntry) => name.endsWith("-sandbox");

/**
 * Ask which official modules a new store starts with.
 *
 * @param prompter Who answers.
 * @param packages The packages of the store.
 * @param log Tells the operator what happens.
 * @param withSandboxes Whether those that stand for a real service are shown too.
 * @returns The names of the modules; none when npm does not answer.
 */
export async function askModules(
  prompter: Prompter,
  packages: Pick<Packages, "search">,
  log: (line: string) => void,
  withSandboxes = false,
): Promise<string[]> {
  if (!prompter.isInteractive) {
    return listOf(await prompter.text({ name: NAME, label: LABEL, isOptional: true }));
  }
  let found: CatalogEntry[];
  try {
    log("Looking for the modules");
    found = await packages.search();
  } catch {
    log("npm did not give the list of modules: install them later, with npm run add.");
    return [];
  }
  const options = found
    .filter(({ folder, state, latest }) => {
      return isModule(folder) && state === "available" && latest;
    })
    .filter((entry) => withSandboxes || !isSandbox(entry))
    .map(({ name, description }) => [
      shortName(name),
      `${shortName(name).padEnd(30)} ${description}`.trimEnd(),
    ]);
  if (options.length === 0) return [];
  return prompter.choices({
    name: NAME,
    label: LABEL,
    options: Object.fromEntries(options) as Record<string, string>,
  });
}
