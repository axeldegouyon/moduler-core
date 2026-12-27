import { medusaIntegrationTestRunner } from "@medusajs/test-utils";
import catalog from "../app/catalog.json";
import {
  adminHeaders,
  APP,
  eventually,
  getRuntime,
  MODULES,
  seedStore,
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
    let config: Awaited<ReturnType<typeof adminHeaders>>["config"];
    const signIn = async () => {
      ({ config } = await adminHeaders(getContainer()));
    };
    const get = async (path: string) => (await api.get(`/admin/moduler/${path}`, config)).data;
    const post = (path: string, body: object = {}) =>
      api.post(`/admin/moduler/${path}`, body, config);
    const paid = async (sku: string, method?: string) => {
      const order = await shopper.buy([{ sku, quantity: 1 }], { method });
      await (await getRuntime(getContainer())).lifecycle.captureAndRoute(order.id);
      return order;
    };
    const rowOf = async (id: string) =>
      (await get(`supplier-orders?order_id=${id}`)).supplier_orders[0];

    it("opens without any supplier module, and can deliver", async () => {
      const modules = MODULES.filter(({ family }) => family !== "supplier");
      await setupStore(getContainer(), { modules });
      await signIn();
      const { suppliers, is_external } = await get("suppliers");
      expect([is_external, suppliers[0].adapter_key]).toEqual([true, "manual"]);
      const { rates } = await get("suppliers/rates");
      expect(rates.methods).toHaveLength(1);
      const { quotes } = await getRuntime(getContainer());
      const parcel = { countryCode: "fr", currencyCode: "eur", weightG: 500, total: 20 };
      expect(await quotes.availableMethods(parcel)).toHaveLength(1);
    });

    it("ships its own orders once the external supplier is off", async () => {
      const { publishableKey } = await seedStore(getContainer(), catalog);
      shopper = new Shopper(api, publishableKey);
      await signIn();
      const before = await paid("MUG");
      const manager = (await adminHeaders(getContainer(), true, "MANAGER")).config;
      const body = { is_external: false };
      expect((await api.post("/admin/moduler/suppliers/external", body, manager)).status).toBe(403);
      expect((await post("suppliers/external", body)).status).toBe(204);

      const { rates } = await get("suppliers/rates");
      const bike = {
        ...rates.methods[0],
        name: "By bike",
        prices: [{ countries: ["fr"], upToG: 9000, amount: 6.5 }],
      };
      const path = `suppliers/${rates.supplier_id}/rates`;
      expect((await post(path, { methods: [bike, bike] })).status).toBe(400);
      expect((await post(path, { methods: [bike] })).status).toBe(204);

      const order = await paid("SET", "standard");
      const row = await rowOf(order.id);
      expect(row).toMatchObject({
        handoff_status: "BY_HAND",
        stage: "RECEIVED",
        shipping_method: { name: "By bike" },
        items: [{ sku: "SET", quantity: 1 }],
      });
      expect(Number(row.shipping_cost)).toBe(6.5);
      expect(row.recipient.city).toBe("Paris");
      const queue = await get("supplier-orders?queue=true");
      expect([queue.count, queue.is_external]).toEqual([1, false]);
      expect((await rowOf(before.id)).handoff_status).toBe("SUBMITTED");

      const slip = await api.get(`/admin/moduler/orders/${order.id}/packing-slip`, {
        ...config,
        responseType: "arraybuffer",
      });
      expect(Buffer.from(slip.data).subarray(0, 5).toString()).toBe("%PDF-");

      const parcel = { carrier: "Post", tracking_number: "T-1" };
      expect((await post(`orders/${order.id}/stage`, { stage: "SHIPPED", parcel })).status).toBe(
        204,
      );
      expect((await get("supplier-orders?queue=true")).count).toBe(0);
      const [sent] = (await rowOf(order.id)).shipments;
      const right = { carrier: "Post", tracking_number: "T-2" };
      expect((await post(`orders/${before.id}/parcels/${sent.id}`, right)).status).toBe(404);
      expect((await post(`orders/${order.id}/parcels/${sent.id}`, right)).status).toBe(204);
      expect((await rowOf(order.id)).shipments[0].tracking_number).toBe("T-2");
      // Medusa's own record of the order follows.
      const { data } = await api.get(`/admin/orders/${order.id}`, config);
      expect(data.order.fulfillment_status).toBe("shipped");
      await eventually(async () =>
        JSON.stringify(await get("logs/audit?text=orders")).includes(order.id),
      );

      const costs = await post("supplier/products", {
        csv: "sku,unit_cost,currency_code\nMUG,3.2,eur",
      });
      expect(costs.data).toEqual({ products: 1 });
      expect((await post("suppliers/external", { is_external: true })).status).toBe(204);
      expect((await get("suppliers")).is_external).toBe(true);
      expect((await get("suppliers/rates")).rates).toBeNull();
    });

    it("keeps the checkout of the carts that were open during the switch", async () => {
      const { publishableKey } = await seedStore(getContainer(), catalog);
      shopper = new Shopper(api, publishableKey);
      await signIn();
      const items = [{ sku: "MUG", quantity: 1 }];
      const [changed, paying] = [
        await shopper.cart(items),
        await shopper.cart(items, { email: "other@example.com" }),
      ];
      const offers = async () =>
        (await shopper.get(`/store/moduler/carts/${changed.id}/shipping`)).data.options;
      await shopper.ship(changed.id);
      await shopper.ship(paying.id);
      const before = await offers();
      expect((await post("suppliers/external", { is_external: false })).status).toBe(204);

      const after = await offers();
      expect(after).toHaveLength(1);
      expect(before.map(({ id }: { id: string }) => id)).not.toContain(after[0].id);
      const [line] = changed.items;
      const path = `/store/carts/${changed.id}/line-items/${line.id}`;
      const { status, data } = await shopper.post(path, { quantity: 2 });
      // The method that is gone leaves the cart: the customer chooses again.
      expect([status, data.cart.shipping_methods]).toEqual([200, []]);

      // Who was already paying keeps what they saw.
      const { order } = (await shopper.pay(paying.id)).data;
      await (await getRuntime(getContainer())).lifecycle.captureAndRoute(order.id);
      expect(await rowOf(order.id)).toMatchObject({ handoff_status: "BY_HAND", stage: "RECEIVED" });
    });

    it("follows the countries of the store in its own prices", async () => {
      await seedStore(getContainer(), catalog);
      await signIn();
      await post("suppliers/external", { is_external: false });
      const { setup } = await get("setup");
      const [france, belgium] = setup.regions;
      const regions = [
        { ...france, countries: ["fr", "lu"], vatRates: { fr: 20, lu: 17 } },
        belgium,
      ];
      expect((await post("setup", { ...setup, id: undefined, regions })).status).toBe(204);
      const { quotes } = await getRuntime(getContainer());
      const parcel = { countryCode: "lu", currencyCode: "eur", weightG: 500, total: 20 };
      expect(await quotes.availableMethods(parcel)).toHaveLength(1);
    });
  },
});
