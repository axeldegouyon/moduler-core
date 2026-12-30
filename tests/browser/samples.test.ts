import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { translationFor } from "@moduler/contracts";
import {
  type StoreFileOf,
  type StoreFileType,
  storeFileSchema,
} from "../../packages/core/src/platform/store-file.js";
import { describe, expect, it } from "vitest";

const FOLDER = join(import.meta.dirname, "../demo");
/** The languages of the template, next to English. */
const LOCALES = ["fr", "es", "de"];

describe("the sample products", () => {
  const read = <Type extends StoreFileType>(name: string) =>
    storeFileSchema.parse(
      JSON.parse(readFileSync(join(FOLDER, `${name}.json`), "utf8")),
    ) as StoreFileOf<Type>;
  const { categories } = read<"category">("categories");
  const { products, words: shared } = read<"product">("products");

  it.each(LOCALES)("are translated in %s", (locale) => {
    const words = translationFor(shared, locale) ?? {};
    for (const { handle, translations } of categories) {
      expect(translationFor(translations, locale)?.name, handle).toBeTruthy();
    }
    for (const { handle, translations, variants } of products) {
      const texts = translationFor(translations, locale);
      expect(texts?.title && texts.description, handle).toBeTruthy();
      const options = variants.flatMap((variant) => Object.entries(variant.options).flat());
      for (const word of [...options, ...variants.map((variant) => variant.title)]) {
        expect(words, handle).toHaveProperty([word]);
      }
    }
  });

  it("name categories that come with them", () => {
    const handles = categories.map(({ handle }) => handle);
    expect(products.flatMap((product) => product.categories)).toEqual(
      expect.arrayContaining(handles),
    );
    expect(handles).toEqual(expect.arrayContaining(products.flatMap((one) => one.categories)));
  });

  it("have their pictures, and a price in euros", () => {
    for (const { handle, images, variants } of products) {
      expect(images.filter((image) => !existsSync(join(FOLDER, image)))).toEqual([]);
      expect(
        variants.filter(({ prices }) => !prices.eur),
        handle,
      ).toEqual([]);
    }
  });
});
