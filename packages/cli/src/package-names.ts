import { CommandError } from "./env-file.js";

const SCOPE = "@modulerjs/";
/** What a store without any theme starts with: nothing can be shown without one. */
export const FIRST_THEME = "theme-linen";
/** `theme-testkit` tests the themes, and is none. */
const NAME = /^(?:@modulerjs\/)?(theme|module)-((?!testkit$)[a-z0-9]+(?:-[a-z0-9]+)*)$/;

/** @param text What the operator typed. @returns Whether it names a theme or a module. */
export const isPackageName = (text: string): boolean => NAME.test(text);

/** @param name A package. @returns Whether it is a theme or a module of Moduler, by its full name. */
export const isOfficial = (name: string): boolean => name.startsWith(SCOPE) && NAME.test(name);

/** @param text A name. @returns It with its scope. @throws {CommandError} If it is not one. */
export function fullName(text: string): string {
  const [, kind, name] = NAME.exec(text) ?? [];
  if (!kind) {
    throw new CommandError(
      `"${text}" is no theme and no module. Type a name such as module-email-smtp.`,
    );
  }
  return `${SCOPE}${kind}-${name}`;
}

/** @param name A theme or a module. @returns The name that the operator types. */
export const shortName = (name: string): string => name.replace(SCOPE, "");

/** @param name A theme or a module. @returns Its folder in a store. */
export function folderOf(name: string): string {
  const [, kind, short] = NAME.exec(name)!;
  return `local/${kind}s/${short}`;
}

/** @param folder The folder of a theme or a module. @returns Whether it is one of a module. */
export const isModule = (folder: string): boolean => folder.startsWith("local/modules/");
