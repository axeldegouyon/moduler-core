import { moduleIntegrationTestRunner } from "@medusajs/test-utils";
import { type BaseConfig, defaultSettings, SETTINGS, SettingsError } from "@modulerjs/config";
import { SETTINGS_MODULE } from "..";
import { StoreModule, StoreSetting } from "../models";
import type SettingsModuleService from "../service";

jest.setTimeout(60_000);

const base = { regions: [{ currency: "eur" }], modules: [] } as unknown as BaseConfig;

moduleIntegrationTestRunner<SettingsModuleService>({
  moduleName: SETTINGS_MODULE,
  resolve: `${__dirname}/..`,
  moduleModels: [StoreModule, StoreSetting],
  testSuite: ({ service }) => {
    // The database is new for each test, but not the service and what it remembers.
    beforeEach(() => service.latest());

    it("writes every setting of a new store, with the operator's answers", async () => {
      const { added } = await service.fill(base, { "identity.name": "Other Store" });
      expect(added).toHaveLength(SETTINGS.length);
      const rows = await service.rowsByKey();
      expect(rows.size).toBe(SETTINGS.length);
      expect(rows.get("identity.name")).toMatchObject({ value: "Other Store", updated_by: null });
      expect(rows.get("returns.windowDays")?.value).toBe(14);
      expect(rows.get("lifecycle.abandonedCartHours")?.value).toEqual([1, 24, 72]);
      expect(rows.get("flags.reviews")?.value).toBe(true);
      expect(rows.get("payments.payLaterMinimum")?.value).toBeNull();
      expect((await service.current()).settings.identity.name).toBe("Other Store");
    });

    it("adds what a new version needs, and leaves the other values alone", async () => {
      await service.fill(base);
      await service.change(base, { "returns.windowDays": 30 }, "user_1");
      await service.deleteStoreSettings(["flags.reviews"]);
      const { added } = await service.fill(base, { "returns.windowDays": 20 });
      expect(added).toEqual(["flags.reviews"]);
      expect((await service.latest()).settings.returns.windowDays).toBe(30);
    });

    it("reports a value that this version refuses, and uses its default", async () => {
      await service.fill(base);
      await service.updateStoreSettings({ key: "returns.windowDays", value: 3 as never });
      expect((await service.fill(base)).refused).toEqual(["returns.windowDays"]);
      expect((await service.latest()).settings.returns.windowDays).toBe(14);
    });

    it("changes several settings at once, or none", async () => {
      await service.fill(base);
      const { before, after } = await service.change(
        base,
        { "shipping.freeOver": { eur: 60 }, "identity.supportEmail": "help@example.com" },
        "user_1",
      );
      expect(before.shipping.freeOver).toEqual({});
      expect(after.shipping.freeOver).toEqual({ eur: 60 });
      expect((await service.rowsByKey()).get("identity.supportEmail")).toMatchObject({
        value: "help@example.com",
        updated_by: "user_1",
      });
      const wrong = { "identity.name": "Not saved", "returns.windowDays": 3 };
      await expect(service.change(base, wrong, "user_1")).rejects.toThrow(SettingsError);
      expect((await service.latest()).settings.identity.name).toBe("Sample Store");
      const reset = await service.change(base, { "shipping.freeOver": null }, "user_1");
      expect(reset.after).toEqual({
        ...defaultSettings(),
        identity: { ...defaultSettings().identity, supportEmail: "help@example.com" },
      });
    });

    it("keeps the changes that two operators save together", async () => {
      await service.fill(base);
      await Promise.all([
        service.change(base, { "retention.eventDays": 60 }, "user_1"),
        service.change(base, { "lifecycle.browseRepeatDays": 20 }, "user_2"),
      ]);
      const { retention, lifecycle } = (await service.latest()).settings;
      expect([retention.eventDays, lifecycle.browseRepeatDays]).toEqual([60, 20]);
    });

    it("gives the same object until a setting changes", async () => {
      await service.fill(base);
      const state = await service.current();
      expect(await service.current()).toBe(state);
      const { after } = await service.change(base, { "returns.windowDays": 30 }, "user_1");
      const next = await service.current();
      expect(next).not.toBe(state);
      expect(next.settings).toBe(after);
    });

    it("opens a store in the language of its operator, with orders without payment", async () => {
      await service.open({ setup: { defaultLocale: "fr" } });
      const { setup, modules } = await service.current();
      expect(setup).toMatchObject({ theme: "linen", defaultLocale: "fr", locales: ["fr"] });
      expect(setup.id).toMatch(/^store-[0-9a-f]{8}$/);
      expect(modules).toMatchObject([{ family: "payment", name: "system", is_active: true }]);
      // Only the first time: the next deployment changes nothing.
      await service.open({ setup: { defaultLocale: "en" } });
      expect((await service.latest()).setup).toEqual(setup);
    });

    it("keeps the setup and the modules, and turns off the module that another replaces", async () => {
      await service.open();
      const before = await service.current();
      await service.saveSetup({ ...before.setup, preparing: ["de"] }, "user_1");
      expect((await service.current()).setup.preparing).toEqual(["de"]);
      const email = (name: string) => ({
        family: "email" as const,
        name,
        is_active: true,
        settings: { host: name },
        secrets: "sealed",
      });
      await service.saveModule(email("smtp"), [], "user_1");
      await service.saveModule(email("other"), ["smtp"], "user_1");
      const { modules } = await service.current();
      const emails = modules.filter(({ family }) => family === "email");
      expect(emails).toEqual([email("other"), { ...email("smtp"), is_active: false }]);
    });
  },
});
