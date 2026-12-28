import { moduleIntegrationTestRunner } from "@medusajs/test-utils";
import { CATALOG_TEXTS_MODULE } from "..";
import * as models from "../models";
import type CatalogTextsModuleService from "../service";

jest.setTimeout(60_000);

moduleIntegrationTestRunner<CatalogTextsModuleService>({
  moduleName: CATALOG_TEXTS_MODULE,
  resolve: `${__dirname}/..`,
  moduleModels: Object.values(models),
  testSuite: ({ service }) => {
    const text = (path: string, seo_title: string | null = null) => ({
      path,
      seo_title,
      seo_description: null,
    });
    const wanted = (id: string, locale: string, path: string) => ({ id, locale, ...text(path) });

    it("replaces the texts of the languages it is given, and keeps the others", async () => {
      await service.save("PRODUCT", "a", { en: text("mug", "The mug"), fr: text("tasse") });
      await service.save("PRODUCT", "a", { en: text("cup"), "fr-BE": text("chope") });
      expect(await service.read("PRODUCT", ["a"])).toEqual({
        a: { en: text("cup"), fr: text("tasse"), "fr-BE": text("chope") },
      });
      await service.save("PRODUCT", "a", { "fr-BE": null });
      expect(Object.keys((await service.read("PRODUCT")).a!)).toEqual(["en", "fr"]);
      expect(await service.find("PRODUCT", "tasse")).toEqual([{ id: "a", locale: "fr" }]);
    });

    it("refuses the address of another one, also in another country of the language", async () => {
      await service.save("PRODUCT", "a", { fr: text("tasse"), en: text("mug") });
      const take = (locale: string, path: string) =>
        service.save("PRODUCT", "b", { [locale]: text(path) });
      await expect(take("fr", "tasse")).rejects.toThrow("Another product (fr) has the address");
      await expect(take("fr-BE", "tasse")).rejects.toThrow("Another product");
      // Another language, and another kind of thing, have addresses of their own.
      await take("en", "tasse");
      await service.save("CATEGORY", "c", { fr: text("tasse") });
      expect(await service.find("PRODUCT", "tasse")).toHaveLength(2);
    });

    it("adds a number to an address that was made and that is taken", async () => {
      await service.save("PRODUCT", "a", { en: text("mug") });
      await service.complete("PRODUCT", [
        wanted("a", "en", "other"),
        wanted("b", "en", "mug"),
        wanted("c", "en", "mug"),
        wanted("d", "en", `${"x".repeat(74)}-long`),
        wanted("e", "en", `${"x".repeat(74)}-long`),
      ]);
      const paths = Object.values(await service.read("PRODUCT")).map(({ en }) => en!.path);
      expect(paths.slice(0, 3)).toEqual(["mug", expect.any(String), expect.any(String)]);
      expect(new Set(paths.slice(1, 3))).toEqual(new Set(["mug-2", "mug-3"]));
      expect(new Set(paths.slice(3))).toEqual(
        new Set([`${"x".repeat(74)}-long`, `${"x".repeat(74)}-2`]),
      );
      // Again, nothing changes.
      await service.complete("PRODUCT", [wanted("b", "en", "mug")]);
      expect(Object.values(await service.read("PRODUCT")).map(({ en }) => en!.path)).toEqual(paths);
    });

    it("keeps one record per address when two operators choose it at the same time", async () => {
      const results = await Promise.allSettled(
        ["a", "b", "c"].map((id) => service.save("CATEGORY", id, { en: text("mugs") })),
      );
      expect(results.filter(({ status }) => status === "fulfilled")).toHaveLength(1);
      expect(await service.find("CATEGORY", "mugs")).toHaveLength(1);
    });

    it("frees the addresses of what is deleted, which a cache still has to forget", async () => {
      await service.save("CATEGORY", "a", { en: text("mugs") });
      await service.forget("CATEGORY", ["a"]);
      await service.forget("CATEGORY", []);
      expect(await service.read("CATEGORY", ["a"])).toEqual({});
      expect(await service.read("CATEGORY", ["a"], true)).toEqual({ a: { en: text("mugs") } });
      await service.save("CATEGORY", "b", { en: text("mugs") });
    });
  },
});
