import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import type { ExecArgs } from "@medusajs/framework/types";
import type { SettingValues } from "@modulerjs/config";
import type * as Runtime from "@modulerjs/core/runtime";
import type * as Import from "@modulerjs/core/services/transfer/import";

const SAMPLES = join(import.meta.dirname, "../../demo");

/** Settings that show more of the store than the defaults do. */
const SETTINGS: SettingValues = {
  "flags.affiliates": true,
  "returns.windowDays": 30,
  "shipping.freeOver": { eur: 60 },
  "shipping.packagingAllowanceG": 100,
};

/**
 * Fill an empty store with the products of `demo/`, an article and sample settings, and publish
 * the drafts of its pages.
 *
 * @param args Medusa's container.
 * @throws If the store sells something already.
 */
export default async function addSamples({ container }: ExecArgs): Promise<void> {
  // The core of the store, and not another copy: it holds the services that Medusa started.
  const load = createRequire(join(process.cwd(), "package.json"));
  const { getRuntime } = load("@modulerjs/core/runtime") as typeof Runtime;
  const { importStoreFile } = load("@modulerjs/core/services/transfer/import") as typeof Import;

  const [known] = await container.resolve("product").listProducts({}, { take: 1, select: ["id"] });
  if (known) throw new Error("This store has products: the samples only go in an empty one");
  const { products } = await importStoreFile(container, join(SAMPLES, "store.json"));
  const { settings, pages, pageStore } = await getRuntime(container);
  await settings.change(SETTINGS, "samples");
  await publishDrafts(pages, pageStore);
  await pages.save(
    {
      type: "BLOG",
      status: "PUBLISHED",
      role: null,
      tags: ["care"],
      hero_media_id: null,
      texts: {
        en: {
          path: "blog/choose-a-mug",
          title: "How to choose a mug you will keep",
          description: "Size, material and handle: three questions to choose well.",
          content: readFileSync(join(SAMPLES, "article.md"), "utf8"),
          seo_title: null,
          seo_description: null,
        },
      },
    },
    "samples",
  );
  container.resolve("logger").info(`Sample products: ${products.created}`);
}

/**
 * Publish the pages that a new store starts from, as an operator does once they are complete.
 *
 * @param pages What saves them.
 * @param store Where they are.
 */
async function publishDrafts(
  pages: Runtime.Runtime["pages"],
  store: Runtime.Runtime["pageStore"],
): Promise<void> {
  const drafts = await store.listPages({ status: "DRAFT" }, { relations: ["texts"] });
  for (const { id, updated_at, texts, type, role, tags, hero_media_id } of drafts) {
    await pages.save(
      {
        type,
        role,
        tags,
        hero_media_id,
        status: "PUBLISHED",
        texts: Object.fromEntries(texts.map(({ locale, ...text }) => [locale, text])),
      },
      "samples",
      { id, updatedAt: updated_at.toISOString() },
    );
  }
}
