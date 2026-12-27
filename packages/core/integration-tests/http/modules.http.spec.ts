import { medusaIntegrationTestRunner } from "@medusajs/test-utils";
import { Modules } from "@medusajs/framework/utils";
import catalog from "../app/catalog.json";
import {
  adminHeaders,
  APP,
  fakeStripe,
  getRuntime,
  MODULES,
  seedStore,
  SECRETS,
  SETUP,
  setupStore,
  Shopper,
  TEST_ENV,
} from "./helpers";

medusaIntegrationTestRunner({
  cwd: APP,
  medusaConfigFile: APP,
  env: TEST_ENV,
  testSuite: ({ api, getContainer }) => {
    let shopper: Shopper;
    let config: object;
    beforeEach(async () => {
      const { publishableKey } = await seedStore(getContainer(), catalog);
      shopper = new Shopper(api, publishableKey);
      ({ config } = await adminHeaders(getContainer()));
    });
    const get = async (path: string) => (await api.get(`/admin/moduler/${path}`, config)).data;
    const post = (path: string, body: object = {}) =>
      api.post(`/admin/moduler/${path}`, body, config);
    const visible = async () => (await shopper.get("/store/moduler/config")).data;
    const moduleOf = async (family: string, name: string) =>
      (await get("modules")).modules.find(
        (one: { family: string; name: string }) => one.family === family && one.name === name,
      );

    it("shows the modules without their keys, to owners only", async () => {
      const stripe = await moduleOf("payment", "stripe");
      expect(stripe).toMatchObject({
        title: "Stripe",
        is_active: true,
        values: { publishableKey: "pk_test_sample" },
        secrets: [
          { name: "secretKey", isRequired: true, is_set: true },
          { name: "webhookSecret", isRequired: true, is_set: true },
          { name: "connectWebhookSecret", isRequired: false, is_set: true },
        ],
        problems: [],
        webhooks: [
          { use: "payments", url: "http://localhost:9000/hooks/payment/stripe_stripe" },
          { use: "payouts", url: "http://localhost:9000/hooks/moduler/payouts/stripe" },
        ],
      });
      const everything = JSON.stringify([await get("modules"), await visible()]);
      for (const secret of [...Object.values(SECRETS.stripe), SECRETS.paypal.clientSecret]) {
        expect(everything).not.toContain(secret);
      }
      const manager = (await adminHeaders(getContainer(), true, "MANAGER")).config;
      for (const path of ["modules", "setup"]) {
        expect((await api.get(`/admin/moduler/${path}`, manager)).status).toBe(403);
        expect((await api.post(`/admin/moduler/${path}`, {}, manager)).status).toBe(403);
      }
    });

    it("turns a payment on and off at once, and still refunds what it took", async () => {
      const cart = await shopper.cart([{ sku: "MUG", quantity: 1 }]);
      const offered = async () => {
        const { data } = await shopper.get(`/store/payment-providers?region_id=${cart.region_id}`);
        return data.payment_providers.map(({ id }: { id: string }) => id).sort();
      };
      expect(await offered()).toEqual([
        "pp_paypal_paypal",
        "pp_stripe_stripe",
        "pp_system_default",
      ]);
      const stripe = { settings: { publishableKey: "pk_test_sample" } };
      expect((await post("modules/payment/stripe", { ...stripe, is_active: false })).status).toBe(
        204,
      );
      expect(await offered()).toEqual(["pp_paypal_paypal", "pp_system_default"]);
      expect((await visible()).modules.map(({ name }: { name: string }) => name)).not.toContain(
        "stripe",
      );

      const payments = getContainer().resolve(Modules.PAYMENT);
      const collection = await payments.createPaymentCollections({
        currency_code: "eur",
        amount: 5,
      });
      const session = await payments.createPaymentSession(collection.id, {
        provider_id: "pp_stripe_stripe",
        currency_code: "eur",
        amount: 5,
        data: {},
      });
      expect(fakeStripe().intents.has(session.data.id as string)).toBe(true);

      expect((await post("modules/payment/system", { is_active: false })).status).toBe(204);
      const last = await post("modules/payment/paypal", { is_active: false });
      expect([last.status, last.data.message]).toEqual([
        400,
        expect.stringContaining("another payment"),
      ]);
    });

    it("refuses an account that is not complete, and keeps the keys that are not sent", async () => {
      const url = "modules/payment/stripe";
      const settings = { publishableKey: "pk_test_other" };
      const wrong = await post(url, { is_active: true, settings: { publishableKey: "sk_live_x" } });
      expect([wrong.status, wrong.data.message]).toEqual([
        400,
        expect.stringContaining("publishableKey"),
      ]);
      const noKey = await post(url, { is_active: true, settings, secrets: { secretKey: "" } });
      expect([noKey.status, noKey.data.message]).toEqual([400, "secretKey: is required"]);
      expect((await post(url, { is_active: true, settings })).status).toBe(204);
      const { modules } = await visible();
      expect(
        modules.find(({ name }: { name: string }) => name === "stripe").browserSettings,
      ).toEqual({
        publishableKey: "pk_test_other",
        configuration: null,
      });
      expect((await moduleOf("payment", "stripe")).problems).toEqual([]);
      expect((await post("modules/payment/unknown", { is_active: true })).status).toBe(404);
      const { data } = await api.get("/admin/moduler/logs/audit?text=modules", config);
      const log = JSON.stringify(data);
      expect(log).toContain("publishableKey changed");
      expect(log).not.toContain("pk_test_other");
    });

    it("moves a country, adds a region and removes another", async () => {
      const [fr, be] = SETUP.regions;
      const setup = { ...(await get("setup")).setup, id: undefined };
      const save = (changes: object) => post("setup", { ...setup, ...changes });
      const world = { ...be, id: "world", name: "World", currency: "usd" };
      const regions = [
        { ...fr, countries: ["fr", "be"], vatRates: { fr: 20, be: 12 } },
        { ...world, countries: ["us"], vatRates: { us: 0 }, paymentProviders: ["system"] },
      ];
      expect((await save({ regions })).status).toBe(204);
      const { data } = await shopper.get("/store/regions?fields=*countries");
      const stored = data.regions.map(
        (region: { name: string; currency_code: string; countries: { iso_2: string }[] }) => [
          region.name,
          region.currency_code,
          region.countries.map(({ iso_2 }) => iso_2).sort(),
        ],
      );
      expect(stored.sort()).toEqual([
        ["France", "eur", ["be", "fr"]],
        ["World", "usd", ["us"]],
      ]);
      const rates = await getContainer().resolve(Modules.TAX).listTaxRates({ code: "vat-be" });
      expect(rates.map(({ rate }) => rate)).toEqual([12]);
      expect((await visible()).regions).toHaveLength(2);
      const twice = await save({
        regions: [fr, { ...world, countries: ["fr"], vatRates: { fr: 1 } }],
      });
      expect([twice.status, twice.data.message]).toEqual([
        400,
        expect.stringContaining("fr already belongs to another region"),
      ]);
      expect((await save({ theme: "unknown" })).status).toBe(400);
      expect((await save({ preparing: ["ja"] })).data.message).toContain("does not speak ja");
    });

    it("opens a language once its pages and its texts are ready", async () => {
      const setup = { ...(await get("setup")).setup, id: undefined };
      const save = (changes: object) => post("setup", { ...setup, ...changes });
      const locales = ["en", "fr", "de"];
      const early = await save({ locales });
      expect([early.status, early.data.message]).toEqual([
        400,
        expect.stringMatching(/de cannot be opened yet.*terms.*home\.title/),
      ]);
      expect((await save({ preparing: ["de"] })).status).toBe(204);
      expect((await visible()).locales).toEqual(["en", "fr"]);
      const german = async () =>
        (await get("setup")).languages.find(({ locale }: { locale: string }) => locale === "de");
      const { texts, pages, products, isLive } = await german();
      expect({ products, isLive }).toEqual({ products: catalog.products.length, isLive: false });

      const { shop, pages: desk, pageStore } = await getRuntime(getContainer());
      const words = Object.fromEntries((texts as string[]).map((name) => [name, "Text"]));
      await shop.save({ texts: { de: words }, pictures: {} }, "user_1");
      for (const role of pages as string[]) {
        const [known] = await pageStore.listPages({ role }, { relations: ["texts"] });
        const own = Object.fromEntries(
          (known?.texts ?? []).map(({ locale, path, title, content }) => [
            locale,
            { path, title, content, description: "", seo_title: null, seo_description: null },
          ]),
        );
        const text = { title: role, path: `${role}-de`, content: "Text", description: "" };
        const draft = {
          type: "PAGE",
          status: "PUBLISHED",
          role,
          tags: [],
          hero_media_id: null,
          texts: { ...own, de: { ...text, seo_title: null, seo_description: null } },
        };
        const version = known && { id: known.id, updatedAt: known.updated_at.toISOString() };
        await desk.save(draft as never, "user_1", version);
      }
      expect(await german()).toMatchObject({ texts: [], pages: [] });
      expect((await save({ locales })).status).toBe(204);
      expect((await visible()).locales).toEqual(locales);
    });

    it("changes nothing at the next deployment", async () => {
      await post("modules/payment/stripe", {
        is_active: false,
        settings: { publishableKey: "pk_test_sample" },
      });
      await setupStore(getContainer());
      expect((await moduleOf("payment", "stripe")).is_active).toBe(false);
      expect(MODULES.some(({ name }) => name === "stripe")).toBe(true);
    });
  },
});
