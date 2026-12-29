import { settingValues } from "@moduler/config";
import type { Core } from "../core.js";
import type { PageRecord } from "../pages/index.js";
import { notAllowed, notFound } from "../platform/errors.js";
import { exportStoreFile, importStoreFiles } from "../transfer/index.js";
import { CatalogCommands, COMMAND } from "./catalog.js";
import { PeopleCommands } from "./people.js";
import { type CommandOf, commandSchema, FEATURES } from "./schema.js";

/** Receives what happens, one line at a time. */
type Say = (line: string) => void;
type Opened = Pick<Core, "platform" | "features" | "db">;

/**
 * Do what a command of the server asks for: turn on or off, remove, list, import or export. One
 * start of the backend does all that the command names.
 *
 * @param core The store, open.
 * @param input The command, as JSON gives it.
 * @param say Receives what happens, for the operator. What was said is done, even if the rest fails.
 * @throws If the command is not valid, or the store refuses it.
 */
export async function runCommand(core: Opened, input: unknown, say: Say): Promise<void> {
  const command = commandSchema.parse(input);
  if (command.action === "turn") return turn(core, command, say);
  if (command.action === "remove") return remove(core, command, say);
  if (command.action === "list") return list(core, command, say);
  if (command.action === "import") {
    for (const { done, leftOut } of await importStoreFiles(core, command.files)) {
      for (const [name, { created, updated }] of Object.entries(done)) {
        say(`${name}: ${created} created, ${updated} updated`);
      }
      leftOut.forEach(say);
    }
    return;
  }
  if (command.action === "export") {
    for (const file of command.files) {
      const { written, leftOut } = await exportStoreFile(core, file);
      const counts = Object.entries(written).map(([name, count]) => `${name}: ${count}`);
      say(counts.join(", "));
      leftOut.forEach(say);
    }
    return;
  }
  const { folders, keepsData } = command;
  for (const folder of folders) {
    await core.features.packageScripts.remove(folder, keepsData);
    say(keepsData ? `The data of ${folder} is kept` : `The data of ${folder} is deleted`);
  }
}

/** Turn modules, products, pages and features on or off, and choose the theme. */
async function turn(
  core: Opened,
  { isOn, modules, theme, products, pages, features }: CommandOf<"turn">,
  say: Say,
): Promise<void> {
  const state = isOn ? "on" : "off";
  for (const folder of modules) {
    // A module can change what the store is able to do, so the services are read each time.
    const { modules: desk } = core.features;
    await desk.turn(folder, isOn, null);
    say(`${folder} is ${state}`);
    const count = isOn
      ? 0
      : (await desk.list()).find((one) => one.folder === folder)?.subscriptions;
    if (count) say(`It charges ${count} subscriptions: their renewals fail until it is on again`);
  }
  if (theme) {
    if (!isOn) throw notAllowed("A store always shows one theme: activate another one instead");
    await core.features.setup.useTheme(theme, COMMAND);
    say(`The store shows the theme ${theme}`);
  }
  if (features.length > 0) {
    const changes = Object.fromEntries(features.map((name) => [`flags.${name}`, isOn]));
    await core.features.settings.change(changes, COMMAND);
    features.forEach((name) => say(`${name} is ${state}`));
  }
  const catalog = new CatalogCommands(core.db, core.features);
  for (const name of products) (await catalog.turnProduct(name, isOn)).forEach(say);
  for (const name of pages) {
    const { id, title } = await pageOf(core, name);
    await core.features.pages.turn(id, isOn ? "PUBLISHED" : "DRAFT", COMMAND);
    say(`The page "${title}" is ${isOn ? "published" : "a draft"}`);
  }
}

/** Remove products, categories, pages and people. */
async function remove(
  core: Opened,
  { products, categories, pages, accounts, isErased }: CommandOf<"remove">,
  say: Say,
): Promise<void> {
  const catalog = new CatalogCommands(core.db, core.features);
  for (const name of products) (await catalog.removeProduct(name)).forEach(say);
  // The pages first: one that goes too has nothing to say about a category.
  for (const name of pages) {
    const { id, title } = await pageOf(core, name);
    await core.features.pages.remove(id);
    say(`The page "${title}" is removed`);
  }
  for (const name of categories) (await catalog.removeCategory(name)).forEach(say);
  const people = new PeopleCommands(core.db, core.features);
  for (const name of accounts) say(await people.remove(name, isErased));
}

/** List what the store has, with the ids that the other commands take. */
async function list(core: Opened, { types }: CommandOf<"list">, say: Say): Promise<void> {
  const { features, db } = core;
  const shown = (isShown: boolean) => (isShown ? "published" : "draft");
  const read: Record<(typeof types)[number], () => Promise<string[][]>> = {
    product: async () =>
      (await new CatalogCommands(db, features).products()).map(({ id, handle, status, title }) => [
        ...[id, handle, shown(status === "PUBLISHED"), title],
      ]),
    category: async () =>
      (await features.categories.list()).map(({ id, handle, is_published, name }) => [
        ...[id, handle, shown(is_published), name],
      ]),
    page: async () => {
      const { defaultLocale } = features.config;
      return (await features.pages.all()).map(({ id, status, type, texts }) => {
        const text = texts.find(({ locale }) => locale === defaultLocale) ?? texts[0];
        const about = [text?.path ?? "", shown(status === "PUBLISHED"), type.toLowerCase()];
        return [id, ...about, text?.title ?? ""];
      });
    },
    account: async () =>
      (await new PeopleCommands(db, features).list()).map(({ id, email, kind, name }) => [
        ...[id, email, kind, name],
      ]),
    feature: async () => {
      const values = settingValues(features.config);
      return FEATURES.map((name) => [name, values[`flags.${name}`] ? "on" : "off"]);
    },
  };
  for (const type of types) {
    const rows = await read[type]();
    if (types.length > 1) say(`${type}:`);
    if (rows.length === 0) say("Nothing yet");
    columns(rows).forEach(say);
  }
}

/** @param rows Texts in columns. @returns One line for each row, with the columns in line. */
function columns(rows: readonly string[][]): string[] {
  const widths = (rows[0] ?? []).map((_, index) =>
    rows.reduce((widest, row) => Math.max(widest, row[index]!.length), 0),
  );
  return rows.map((row) =>
    row
      .map((text, index) => text.padEnd(widths[index]!))
      .join("  ")
      .trimEnd(),
  );
}

/**
 * Find a page.
 *
 * @param core The store.
 * @param name Its id, or its address in one of its languages.
 * @returns Its id and its title.
 * @throws {StoreError} If there is none, or several.
 */
async function pageOf(core: Opened, name: string): Promise<{ id: string; title: string }> {
  const path = name.replace(/^\//, "");
  const isIt = ({ id, texts }: PageRecord) =>
    id === name || texts.some((text) => text.path === path);
  const pages = (await core.features.pages.all()).filter(isIt);
  const [page] = pages;
  if (page && pages.length === 1) return { id: page.id, title: page.texts[0]?.title ?? name };
  const ids = pages.map(({ id }) => id).join(", ");
  throw notFound(
    page
      ? `Several pages have the address "${name}": give an id, ${ids}`
      : `The store has no page "${name}"`,
  );
}
