import type { MedusaContainer } from "@medusajs/framework/types";
import { MedusaError } from "@medusajs/framework/utils";
import { settingValues } from "@moduler/config";
import { getRuntime, type Runtime } from "../../runtime";
import { exportStoreFile } from "../transfer/export";
import { importStoreFiles } from "../transfer/import";
import { CatalogDesk } from "./catalog-desk";
import { type CommandOf, commandSchema, FEATURES, type StoreCommand } from "./schema";

/** Who the logs name for what a command of the server does. */
const COMMAND = "command";

/** Receives what happens, one line at a time. */
type Say = (line: string) => void;

/**
 * Do what a command of the server asks for: turn on or off, remove, list, import or export. One
 * start of the backend does all that the command names.
 *
 * @param container Medusa's container.
 * @param input The command, as JSON gives it.
 * @param say Receives what happens, for the operator. What was said is done, even if the rest fails.
 * @throws {MedusaError} If the command is not valid, or the store refuses it.
 */
export async function runCommand(
  container: MedusaContainer,
  input: unknown,
  say: Say,
): Promise<void> {
  const command: StoreCommand = commandSchema.parse(input);
  const runtime = await getRuntime(container);
  if (command.action === "turn") return turn(container, command, say);
  if (command.action === "remove") return remove(container, command, say);
  if (command.action === "list") return list(container, command, say);
  if (command.action === "import") {
    for (const { done, leftOut } of await importStoreFiles(container, command.files)) {
      for (const [name, { created, updated }] of Object.entries(done)) {
        say(`${name}: ${created} created, ${updated} updated`);
      }
      leftOut.forEach(say);
    }
    return;
  }
  if (command.action === "export") {
    for (const file of command.files) {
      const { written, leftOut } = await exportStoreFile(container, file);
      say(
        Object.entries(written)
          .map(([name, count]) => `${name}: ${count}`)
          .join(", "),
      );
      leftOut.forEach(say);
    }
    return;
  }
  for (const folder of command.folders) {
    await runtime.packageScripts.remove(folder);
    say(`The data of ${folder} is deleted`);
  }
}

/** Turn modules, products, pages and features on or off, and choose the theme. */
async function turn(
  container: MedusaContainer,
  { isOn, modules, theme, products, pages, features }: CommandOf<"turn">,
  say: Say,
): Promise<void> {
  const state = isOn ? "on" : "off";
  for (const folder of modules) {
    // A module can change what the store is able to do, so the services are read each time.
    await (await getRuntime(container)).modules.turn(folder, isOn, null);
    say(`${folder} is ${state}`);
  }
  if (theme) {
    if (!isOn) {
      const message = "A store always shows one theme: activate another one instead";
      throw new MedusaError(MedusaError.Types.NOT_ALLOWED, message);
    }
    await (await getRuntime(container)).setup.useTheme(theme, COMMAND);
    say(`The store shows the theme ${theme}`);
  }
  if (features.length > 0) {
    const changes = Object.fromEntries(features.map((name) => [`flags.${name}`, isOn]));
    await (await getRuntime(container)).settings.change(changes, COMMAND);
    features.forEach((name) => say(`${name} is ${state}`));
  }
  const runtime = await getRuntime(container);
  for (const name of products)
    (await catalogOf(container, runtime).turnProduct(name, isOn)).forEach(say);
  for (const name of pages) {
    const { id, title } = await pageOf(runtime, name);
    await runtime.pages.turn(id, isOn ? "PUBLISHED" : "DRAFT", COMMAND);
    say(`The page "${title}" is ${isOn ? "published" : "a draft"}`);
  }
}

/** Remove products, categories, pages and people. */
async function remove(
  container: MedusaContainer,
  { products, categories, pages, accounts, isErased }: CommandOf<"remove">,
  say: Say,
): Promise<void> {
  const runtime = await getRuntime(container);
  const catalog = catalogOf(container, runtime);
  for (const name of products) (await catalog.removeProduct(name)).forEach(say);
  // The pages first: one that goes too has nothing to say about a category.
  for (const name of pages) {
    const { id, title } = await pageOf(runtime, name);
    await runtime.pages.remove(id);
    say(`The page "${title}" is removed`);
  }
  for (const name of categories) (await catalog.removeCategory(name)).forEach(say);
  for (const name of accounts) say(await runtime.people.remove(name, isErased));
}

/** List what the store has, with the ids that the other commands take. */
async function list(
  container: MedusaContainer,
  { types }: CommandOf<"list">,
  say: Say,
): Promise<void> {
  const runtime = await getRuntime(container);
  const catalog = catalogOf(container, runtime);
  const shown = (isShown: boolean) => (isShown ? "published" : "draft");
  const read: Record<(typeof types)[number], () => Promise<string[][]>> = {
    product: async () =>
      (await catalog.products()).map((row) => [
        ...[row.id, row.handle, shown(row.status === "published"), row.title],
      ]),
    category: async () =>
      (await catalog.categories()).map((row) => [
        row.id,
        row.handle,
        shown(row.is_active),
        row.name,
      ]),
    page: async () => {
      const { defaultLocale } = runtime.config;
      const rows = await runtime.pageStore.listPages(
        {},
        { relations: ["texts"], order: { id: "ASC" } },
      );
      return rows.map(({ id, status, type, texts }) => {
        const text = texts.find(({ locale }) => locale === defaultLocale) ?? texts[0];
        const about = [text?.path ?? "", shown(status === "PUBLISHED"), type.toLowerCase()];
        return [id, ...about, text?.title ?? ""];
      });
    },
    account: async () =>
      (await runtime.people.list()).map(({ id, email, kind, name }) => [id, email, kind, name]),
    feature: async () => {
      const values = settingValues(runtime.config);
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
    Math.max(...rows.map((row) => row[index]!.length)),
  );
  return rows.map((row) =>
    row
      .map((text, index) => text.padEnd(widths[index]!))
      .join("  ")
      .trimEnd(),
  );
}

/** @returns What turns the products on and off, and removes them. */
function catalogOf(container: MedusaContainer, runtime: Runtime): CatalogDesk {
  const { subscriptions, pageStore, addresses, storefrontCache } = runtime;
  return new CatalogDesk({
    ...{ container, subscriptions, addresses, storefrontCache },
    pages: pageStore,
  });
}

/**
 * Find a page.
 *
 * @param runtime The services.
 * @param name Its id, or its address in one of its languages.
 * @returns Its id and its title.
 * @throws {MedusaError} If there is none, or several.
 */
async function pageOf(
  { pageStore }: Runtime,
  name: string,
): Promise<{ id: string; title: string }> {
  const path = name.replace(/^\//, "");
  const pages = (await pageStore.listPages({}, { relations: ["texts"] })).filter(
    ({ id, texts }) => id === name || texts.some((text) => text.path === path),
  );
  const [page] = pages;
  if (page && pages.length === 1) return { id: page.id, title: page.texts[0]?.title ?? name };
  const ids = pages.map(({ id }) => id).join(", ");
  throw new MedusaError(
    MedusaError.Types.NOT_FOUND,
    page
      ? `Several pages have the address "${name}": give an id, ${ids}`
      : `The store has no page "${name}"`,
  );
}
