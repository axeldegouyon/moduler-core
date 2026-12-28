import { moduleIntegrationTestRunner } from "@medusajs/test-utils";
import { REDIRECTS_MODULE } from "..";
import * as models from "../models";
import type RedirectsModuleService from "../service";

jest.setTimeout(60_000);

moduleIntegrationTestRunner<RedirectsModuleService>({
  moduleName: REDIRECTS_MODULE,
  resolve: `${__dirname}/..`,
  moduleModels: Object.values(models),
  testSuite: ({ service }) => {
    const at = (entityId: string, path: string, locale?: string) => ({ entityId, path, locale });
    const redirects = async () =>
      (await service.listRedirects()).map(({ entity_id, locale, from, to }) =>
        [entity_id, locale, `${from} > ${to}`].filter(Boolean).join(" "),
      );

    it("keeps the old address of each record that moved, in one go", async () => {
      await service.record("PRODUCT", [at("a", "one"), at("b", "two"), at("c", "three")]);
      expect(await redirects()).toEqual([]);
      const moved = [at("a", "uno"), at("b", "two"), at("c", "tres")];
      await service.record("PRODUCT", moved);
      await service.record("PRODUCT", moved);
      expect(await redirects()).toEqual(["a one > uno", "c three > tres"]);
    });

    it("lets two records swap their addresses", async () => {
      await service.record("PRODUCT", [at("a", "one"), at("b", "two")]);
      await service.record("PRODUCT", [at("a", "two"), at("b", "one")]);
      expect(await redirects()).toEqual([]);
    });

    it("moves one language without the others", async () => {
      await service.record("PAGE", [at("p", "returns", "en"), at("p", "retours", "fr")]);
      await service.record("PAGE", [at("p", "send-back", "en")]);
      expect(await redirects()).toEqual(["p en returns > send-back"]);
    });

    it("keeps one record per address, even when it is given twice", async () => {
      await service.record("CATEGORY", [at("a", "same"), at("b", "same")]);
      expect(await service.listPathRecords({ path: "same" })).toHaveLength(1);
    });
  },
});
