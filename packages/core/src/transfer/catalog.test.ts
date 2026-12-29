import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { StoreFileInputOf } from "@moduler/config";
import { afterAll, beforeAll, expect, it } from "vitest";
import { openTestCore, type TestCore } from "../testing.js";
import { exportStoreFile } from "./export.js";
import { importStore, importStoreFiles } from "./import.js";

/** The sample catalog, with its pictures. */
const DEMO = fileURLToPath(new URL("../../../store-testkit/demo", import.meta.url));

let test: TestCore;
let folder: string;
beforeAll(async () => {
  folder = await mkdtemp(join(tmpdir(), "moduler-transfer-"));
  const setup = { locales: ["en", "fr"], preparing: ["de"] };
  test = await openTestCore({ env: { FILES_FOLDER: join(folder, "static") } }, { setup });
  await cp(DEMO, join(folder, "demo"), { recursive: true });
});
afterAll(async () => {
  await test?.close();
  await rm(folder, { recursive: true, force: true });
});

/** Writes the catalog, and gives it back without the folder of the pictures. */
async function exported(name: string) {
  const files = {
    product: join(folder, `${name}-p.json`),
    category: join(folder, `${name}-c.json`),
  };
  const reports = [
    await exportStoreFile(test.core, { path: files.category, type: "category" }),
    await exportStoreFile(test.core, { path: files.product, type: "product" }),
  ];
  const text = async (path: string) =>
    (await readFile(path, "utf8")).replaceAll(`${name}-p-pictures/`, "");
  return {
    files,
    reports,
    categories: JSON.parse(await text(files.category)),
    products: JSON.parse(await text(files.product)),
  };
}

it("imports the sample catalog, exports it, and imports it again without a change", async () => {
  const files = ["products.json", "categories.json"].map((name) => ({
    path: join(folder, "demo", name),
  }));
  const [categories, products] = await importStoreFiles(test.core, files);
  expect(categories!.type).toBe("category");
  expect(products!.leftOut).toEqual([]);
  expect(products!.done.products!.updated).toBe(0);
  const count = products!.done.products!.created;
  expect(count).toBeGreaterThan(2);
  const first = await exported("first");
  expect(first.reports.flatMap(({ leftOut }) => leftOut)).toEqual([]);
  expect(first.products.products).toHaveLength(count);
  const pictures = async () =>
    (await test.core.features.media.list({ limit: 100, offset: 0 })).count;
  const before = await pictures();
  expect(before).toBeGreaterThan(0);
  const again = await importStoreFiles(test.core, [
    { path: first.files.product },
    { path: first.files.category },
    ...files,
  ]);
  expect(
    again.flatMap(({ done }) => Object.values(done)).every(({ created }) => created === 0),
  ).toBe(true);
  const second = await exported("second");
  expect(second.products).toEqual(first.products);
  expect(second.categories).toEqual(first.categories);
  expect(await pictures()).toBe(before);
});

it("keeps what was counted and what was translated since the file", async () => {
  const { products, stock } = test.core.features;
  const file = (over: object): StoreFileInputOf<"product"> => ({
    type: "product",
    products: [
      {
        handle: "scarf",
        title: "Scarf",
        published: false,
        variants: [{ sku: "SCARF", title: "Scarf", prices: { eur: 30 }, stock: 10 }],
        ...over,
      },
    ],
  });
  await importStore(test.core, [{ input: file({}) }]);
  const {
    products: [found],
  } = await products.list({ q: "scarf", limit: 1, offset: 0 });
  const [variant] = found!.variants;
  const location_id = await stock.mainPlace();
  await stock.set([{ variant_id: variant!.id, location_id, on_hand: 4 }]);
  await products.save(found!.id, { texts: { de: { title: "Schal" } } }, "operator");
  const [report] = await importStore(test.core, [
    {
      input: file({
        title: "Warm scarf",
        translations: { fr: { title: "Écharpe" }, es: { title: "Bufanda" } },
      }),
    },
  ]);
  expect(report!.done.products).toEqual({ created: 0, updated: 1 });
  const after = await products.read(found!.id);
  expect(after.variants).toMatchObject([{ id: variant!.id, stock: 4 }]);
  expect(after.texts).toMatchObject({
    en: { title: "Warm scarf", path: "scarf" },
    fr: { title: "Écharpe" },
    de: { title: "Schal" },
  });
});

it("takes a product without the categories that the store lacks, and says so", async () => {
  const [report] = await importStore(test.core, [
    {
      input: {
        type: "product",
        products: [
          {
            handle: "belt",
            title: "Belt",
            categories: ["unknown"],
            published: false,
            variants: [{ sku: "BELT", title: "Belt", prices: { eur: 15 } }],
          },
        ],
      },
    },
  ]);
  expect(report!.leftOut).toEqual([
    'The store has no category "unknown": products that come without it: 1',
  ]);
});

it("refuses a wrong file before anything changes", async () => {
  const path = join(folder, "wrong.json");
  await writeFile(path, JSON.stringify({ type: "category", categories: [] }));
  await expect(importStoreFiles(test.core, [{ path, type: "product" }])).rejects.toThrow(
    'The file holds the type "category", not "product"',
  );
  await expect(importStore(test.core, [{ input: { products: [] } }])).rejects.toThrow(
    /must say what it holds/,
  );
  const picture = {
    type: "product",
    products: [
      {
        handle: "spy",
        title: "Spy",
        images: ["../secret.png"],
        published: false,
        variants: [{ sku: "SPY", title: "Spy", prices: { eur: 1 } }],
      },
    ],
  };
  await expect(importStore(test.core, [{ input: picture, folder }])).rejects.toThrow(/images/);
});
