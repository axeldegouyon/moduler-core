import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import type { ExecArgs } from "@medusajs/framework/types";
import type { SettingValues } from "@modulerjs/config";
import type * as Runtime from "@modulerjs/core/runtime";
import type * as Import from "@modulerjs/core/services/store/import";

const SAMPLES = join(import.meta.dirname, "../../demo");

/** Settings that show more of the store than the defaults do. */
const SETTINGS: SettingValues = {
  "flags.affiliates": true,
  "returns.windowDays": 30,
  "shipping.freeOver": { eur: 60 },
  "shipping.packagingAllowanceG": 100,
};

/**
 * Fill an empty store with the products of `demo/`, an article and sample settings.
 *
 * @param args Medusa's container.
 * @throws If the store sells something already.
 */
export default async function addSamples({ container }: ExecArgs): Promise<void> {
  // The core of the store, and not another copy: it holds the services that Medusa started.
  const load = createRequire(join(process.cwd(), "package.json"));
  const { getRuntime } = load("@modulerjs/core/runtime") as typeof Runtime;
  const { importCatalogFile } = load("@modulerjs/core/services/store/import") as typeof Import;

  const report = await importCatalogFile(container, join(SAMPLES, "catalog.json"), {
    onlyWhenEmpty: true,
  });
  if (!report) throw new Error("This store has products: the samples only go in an empty one");
  const { settings, pages } = await getRuntime(container);
  await settings.change(SETTINGS, "samples");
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
  container.resolve("logger").info(`Sample products: ${report.created}`);
}
