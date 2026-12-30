import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import type { SettingValues } from "@moduler/contracts";
import type * as Backend from "../../packages/core/src/index.js";
import type * as Opening from "../../packages/core/src/commands/open.js";
import type { StoreAnswers } from "../../packages/core/src/settings/index.js";
import type * as Transfer from "../../packages/core/src/transfer/index.js";
import { OPERATOR } from "./operator.ts";
import { readEnvFile } from "./store-files.ts";

const SAMPLES = join(import.meta.dirname, "../demo");
/** Who the store says made these changes. */
const AUTHOR = "samples";

/** Settings that show more of the store than the defaults do. */
const SETTINGS: SettingValues = { "returns.windowDays": 30 };

/** A feature of the store, turned on. */
const feature = (name: string, settings: Record<string, unknown> = {}) => ({
  ...{ family: "feature" as const, name, settings },
});

/** Four languages, every feature, and orders without payment: nothing goes to an outside service. */
const ANSWERS: StoreAnswers = {
  setup: { locales: ["en", "fr", "es", "de"] },
  settings: { "checkout.disabled": false },
  modules: [
    { family: "payment", name: "system" },
    { family: "analytics", name: "recorder" },
    {
      ...{ family: "product", name: "physical" },
      settings: { freeOver: { eur: 60 }, packagingAllowanceG: 100 },
    },
    ...["affiliates", "promotions", "reporting", "reviews", "subscriptions"].map((name) =>
      feature(name),
    ),
  ],
};

type Env = Readonly<Record<string, string | undefined>>;
/** What the tests use of a backend, and that it keeps for itself. */
type Inside = Pick<typeof Opening, "openStore"> & Pick<typeof Transfer, "importStoreFiles">;

/**
 * Open the database of the tests with sample products, before the store starts on it.
 *
 * @param root The root of the store.
 * @param env The environment of the tests.
 * @throws If the store lacks a module that the tests use.
 */
export function openWithSamples(root: string, env: Env): Promise<void> {
  return withBackend(root, env, async (core, { openStore, importStoreFiles }) => {
    await openStore(core, ANSWERS);
    await core.features.operators.createOwner(OPERATOR);
    await addSamples(core, importStoreFiles);
  });
}

/**
 * Add the sample products to the store of the developer. A store that sells something is refused.
 *
 * @param root The root of the store.
 * @returns How many products were added.
 * @throws If the store has products, or its database does not answer.
 */
export function loadSamples(root: string): Promise<number> {
  const env = {
    // As in the program of the store, whose pictures are in the folder of the app.
    FILES_FOLDER: join(root, "apps/core/static"),
    ...readEnvFile(join(root, "local/.env")),
    ...process.env,
  };
  return withBackend(root, env, async (core, { importStoreFiles }) => {
    const { count } = await core.features.products.list({ limit: 1, offset: 0 });
    if (count > 0) throw new Error("This store has products: the samples only go in an empty one");
    return addSamples(core, importStoreFiles);
  });
}

/**
 * Work with the backend of a store. It is the one that the store installed, and not another copy.
 *
 * @param root The root of the store.
 * @param env Its environment.
 * @param work Uses the backend, which closes after.
 * @returns What it returns.
 */
async function withBackend<T>(
  root: string,
  env: Env,
  work: (core: Backend.Core, inside: Inside) => Promise<T>,
): Promise<T> {
  const { resolve } = createRequire(join(root, "apps/core/package.json"));
  const built = join(dirname(resolve("@moduler/core/package.json")), "dist");
  const load = (file: string): Promise<unknown> => import(pathToFileURL(join(built, file)).href);
  const [{ Core, loadModules, loadThemes }, { openStore }, { importStoreFiles }] =
    (await Promise.all(
      ["index.js", "commands/open.js", "transfer/index.js"].map((file) => load(file)),
    )) as [typeof Backend, typeof Opening, typeof Transfer];
  const core = await Core.open({
    env: { ...env, LOG_LEVEL: "error" },
    modules: loadModules(root),
    themes: loadThemes(root),
  });
  try {
    return await work(core, { openStore, importStoreFiles });
  } finally {
    await core.close();
  }
}

/**
 * Fill an empty store with the products of `demo/`, an article and sample settings, and publish
 * the drafts of its pages.
 *
 * @param core The store.
 * @param importStoreFiles Reads the products.
 * @returns How many products it has.
 */
async function addSamples(
  core: Backend.Core,
  importStoreFiles: Inside["importStoreFiles"],
): Promise<number> {
  const files = ["categories", "products"].map((name) => ({ path: join(SAMPLES, `${name}.json`) }));
  const [, report] = await importStoreFiles(core, files);
  const { features, platform } = core;
  await platform.settings.change(features.base, SETTINGS, AUTHOR);
  // The pages that a new store starts from, as an operator does once they are complete.
  const { pages } = await features.pages.list({ limit: 100, offset: 0 });
  for (const { id } of pages) await features.pages.turn(id, "PUBLISHED", AUTHOR);
  await features.pages.save(
    {
      type: "ARTICLE",
      status: "PUBLISHED",
      role: null,
      tags: ["care"],
      hero_media_id: null,
      texts: {
        en: {
          path: "choose-a-mug",
          title: "How to choose a mug you will keep",
          description: "Size, material and handle: three questions to choose well.",
          content: readFileSync(join(SAMPLES, "article.md"), "utf8"),
          seo_title: null,
          seo_description: null,
        },
      },
    },
    AUTHOR,
  );
  return report!.done.products!.created;
}
