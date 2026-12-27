import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { catalogSeedSchema, translationFor } from "@modulerjs/config";
import { describe, expect, it } from "vitest";

const FOLDER = join(import.meta.dirname, "../demo");
/** The languages of the template, next to English. */
const LOCALES = ["fr", "es", "de"];

describe("the sample products", () => {
  const catalog = catalogSeedSchema.parse(
    JSON.parse(readFileSync(join(FOLDER, "catalog.json"), "utf8")),
  );

  it.each(LOCALES)("are translated in %s", (locale) => {
    const words = translationFor(catalog.words, locale) ?? {};
    for (const { handle, translations } of catalog.categories) {
      expect(translationFor(translations, locale)?.name, handle).toBeTruthy();
    }
    for (const { handle, translations, variants } of catalog.products) {
      const texts = translationFor(translations, locale);
      expect(texts?.title && texts.description, handle).toBeTruthy();
      const options = variants.flatMap((variant) => Object.entries(variant.options).flat());
      for (const word of [...options, ...variants.map((variant) => variant.title)]) {
        expect(words, handle).toHaveProperty([word]);
      }
    }
  });

  it("have their pictures, and a price in euros", () => {
    for (const { handle, images, variants } of catalog.products) {
      expect(images.filter((image) => !existsSync(join(FOLDER, image)))).toEqual([]);
      expect(
        variants.filter(({ prices }) => !prices.eur),
        handle,
      ).toEqual([]);
    }
  });
});
