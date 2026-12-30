import {
  editedLocales,
  mainCurrency,
  isFeature,
  moduleFolder,
  type SettingValues,
  type StoreConfig,
  type StoreSetup,
} from "@moduler/contracts";
import { z } from "zod";
import { type App, readBody } from "../http.js";

const valuesSchema = z.strictObject({
  values: z
    .record(z.string().max(100), z.unknown())
    .refine((values) => Object.keys(values).length > 0),
});
const locale = z.string().max(5);
const setupSchema = z.strictObject({
  defaultLocale: locale,
  locales: z.array(locale).max(100),
  preparing: z.array(locale).max(100),
  defaultRegion: z.string().max(60),
  regions: z.array(z.record(z.string().max(60), z.unknown())).max(50),
});

/** @param config The store. @returns The currencies that the prices of the products are typed in. */
function typedCurrencies(config: StoreConfig): string[] {
  if (config.prices.method === "converted") return [mainCurrency(config)];
  return [...new Set(config.regions.map(({ currency }) => currency))];
}

/** @param app Where the owners decide how the store works. */
export function settingsAdminRoutes(app: App): void {
  // What every page of the admin needs to know, whoever reads it.
  app.get("/store", (c) => {
    const { config, links, kinds } = c.var.features;
    return c.json({
      name: config.identity.name,
      time_zone: config.identity.timeZone,
      default_locale: config.defaultLocale,
      locales: config.locales,
      edited_locales: editedLocales(config),
      currencies: [...new Set(config.regions.map(({ currency }) => currency))],
      price_currencies: typedCurrencies(config),
      regions: config.regions.map(({ id, name, currency, countries }) => ({
        ...{ id, name, currency, countries },
      })),
      features: config.modules.flatMap((one) => (isFeature(one) ? moduleFolder(one) : [])),
      product_kinds: kinds.choices,
      store_url: links.storeUrl,
      is_checkout_disabled: config.checkout.disabled,
    });
  });
  app.get("/settings", async (c) => {
    const { settings, config } = c.var.features;
    const currencies = [...new Set(config.regions.map(({ currency }) => currency))];
    return c.json({ settings: await settings.list(), currencies });
  });
  app.post("/settings", async (c) => {
    const { values } = await readBody(c, valuesSchema);
    const { settings } = c.var.features;
    c.set("changes", await settings.change(values as SettingValues, c.var.operator.id));
    return c.body(null, 204);
  });
  app.get("/setup", async (c) => c.json(await c.var.features.setup.read()));
  app.post("/setup", async (c) => {
    // The desk checks every field, and says what is wrong in words.
    const setup = (await readBody(c, setupSchema)) as unknown as Omit<StoreSetup, "id" | "theme">;
    c.set("changes", await c.var.features.setup.save(setup, c.var.operator.id));
    return c.body(null, 204);
  });
  app.get("/themes", async (c) => c.json({ themes: await c.var.features.setup.listThemes() }));
  app.post("/themes", async (c) => {
    const { name } = await readBody(c, z.strictObject({ name: z.string().max(60) }));
    c.set("changes", await c.var.features.setup.useTheme(name, c.var.operator.id));
    return c.body(null, 204);
  });
}
