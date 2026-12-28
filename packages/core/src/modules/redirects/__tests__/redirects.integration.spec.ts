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
    const en = (path: string) => ({ locale: "en", path });

    it("finds what had an address, in the language in which it was its own", async () => {
      await service.remember("PRODUCT", "a", [en("one"), { locale: "fr", path: "un" }, en("two")]);
      expect(await service.find("PRODUCT", "one")).toEqual([{ id: "a", locale: "en" }]);
      expect(await service.find("PRODUCT", "un")).toEqual([{ id: "a", locale: "fr" }]);
      expect(await service.find("PAGE", "one")).toEqual([]);
    });

    it("gives an address to the last record that had it", async () => {
      await service.remember("PRODUCT", "a", [en("one")]);
      await service.remember("PRODUCT", "b", [en("one")]);
      await service.remember("PRODUCT", "b", [en("one")]);
      expect(await service.find("PRODUCT", "one")).toEqual([{ id: "b", locale: "en" }]);
      expect(await service.listPathRecords()).toHaveLength(1);
    });

    it("forgets the addresses of what is gone, and of nothing else", async () => {
      await service.remember("PAGE", "a", [en("one")]);
      await service.remember("PAGE", "b", [en("two")]);
      await service.forget("PAGE", ["a"]);
      await service.forget("PAGE", []);
      expect(await service.find("PAGE", "one")).toEqual([]);
      expect(await service.find("PAGE", "two")).toHaveLength(1);
      await service.remember("PAGE", "c", []);
    });
  },
});
