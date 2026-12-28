import { medusaIntegrationTestRunner } from "@medusajs/test-utils";
import { Modules } from "@medusajs/framework/utils";
import { SandboxDisputes, SandboxPayouts } from "@moduler/module-payment-sandbox/server";
import catalog from "../app/catalog.json";
import {
  adminHeaders,
  APP,
  getRuntime,
  MODULES,
  seedStore,
  SETTINGS,
  Shopper,
  signIn,
  TEST_ENV,
} from "./helpers";

const SECRET = TEST_ENV.MODULER_SIGNING_SECRET;
const CREATOR = "creator@example.com";

/** Nothing in the core knows the sandbox: what works here works with any payment module. */
medusaIntegrationTestRunner({
  cwd: APP,
  medusaConfigFile: APP,
  env: TEST_ENV,
  testSuite: ({ api, getContainer }) => {
    let shopper: Shopper;
    let config: Awaited<ReturnType<typeof adminHeaders>>["config"];
    beforeEach(async () => {
      const { publishableKey } = await seedStore(getContainer(), catalog, {
        modules: [
          ...MODULES.filter(({ name }) => name !== "stripe" && name !== "paypal"),
          { family: "payment", name: "sandbox" },
        ],
        settings: {
          ...SETTINGS,
          "affiliates.payouts.providers": ["sandbox"],
          // Neither of these payments keeps cards.
          "flags.subscriptions": false,
          "flags.oneClickBuy": false,
        },
      });
      shopper = new Shopper(api, publishableKey);
      ({ config } = await adminHeaders(getContainer()));
    });
    const get = async (path: string) => (await api.get(`/admin/moduler/${path}`, config)).data;
    const post = (path: string, body: object = {}) =>
      api.post(`/admin/moduler/${path}`, body, config);
    const receive = (path: string, { rawBody, headers }: { rawBody: string; headers: object }) =>
      api.post(path, rawBody, { headers, validateStatus: () => true });

    it("locks what needs saved cards, and offers what can pay affiliates", async () => {
      const { settings } = await get("settings");
      const settingOf = (key: string) =>
        settings.find((setting: { key: string }) => setting.key === key);
      expect(settingOf("flags.subscriptions").locked).toBe("NEEDS_CARDS");
      expect(settingOf("affiliates.payouts.providers")).toMatchObject({
        value: ["sandbox"],
        options: ["sandbox"],
        titles: { sandbox: "Sandbox" },
      });
      const refused = await post("settings", { values: { "flags.oneClickBuy": true } });
      expect(refused.status).toBe(400);
      expect(refused.data.message).toContain("needs a payment that keeps cards");
    });

    it("follows a dispute from its message to its result", async () => {
      const runtime = await getRuntime(getContainer());
      const order = await shopper.buy([{ sku: "MUG", quantity: 1 }]);
      await runtime.lifecycle.captureAndRoute(order.id);
      const { payments } = (await runtime.orders.read(order.id))!;
      const data = { id: "sandbox_1" };
      await getContainer()
        .resolve(Modules.PAYMENT)
        .updatePayment({ id: payments[0]!.id, data } as never);
      const contest = { paymentId: data.id, amount: 10, currency: "eur", status: "OPEN" } as const;
      const path = "/hooks/payment/sandbox_sandbox";
      const forged = new SandboxDisputes("another secret").sign(contest);
      expect((await receive(path, forged)).status).toBe(401);
      expect((await receive(path, new SandboxDisputes(SECRET).sign(contest))).status).toBe(200);
      const { disputes } = await get("disputes?open=true");
      expect(disputes).toMatchObject([
        { provider: "Sandbox", order_number: order.display_id, amount: 10, url: null },
      ]);
      expect((await post(`disputes/${disputes[0].id}`, { status: "WON" })).status).toBe(204);
      expect((await get("disputes?open=true")).disputes).toEqual([]);
    });

    it("pays an affiliate, and gives back what the provider returns", async () => {
      const runtime = await getRuntime(getContainer());
      const affiliate = { handle: "creator", display_name: "Creator", contact_email: CREATOR };
      const { id } = (await post("affiliates", affiliate)).data;
      const portal = await signIn(shopper, getContainer(), CREATOR, "affiliate");
      const me = async () => (await portal.get("/store/moduler/affiliate-portal/me")).data;
      expect((await me()).payout_method).toMatchObject({
        available: [{ name: "sandbox", title: "Sandbox", asks_email: true }],
        provider: null,
      });
      const choose = (provider: string) =>
        portal.post("/store/moduler/affiliate-portal/payout-method", {
          ...{ provider, email: "pay@example.com", locale: "en" },
        });
      expect((await choose("paypal")).status).toBe(400);
      expect((await choose("sandbox")).data).toEqual({ url: null });
      expect((await me()).payout_method).toMatchObject({
        ...{ provider: "Sandbox", ready: true, account: "p…@example.com" },
      });

      await runtime.affiliates.creditOrder({
        ...{ orderId: "order_1", affiliateId: id, source: "CODE", currencyCode: "eur" },
        ...{ orderEmail: "shopper@example.com", baseAmount: 100 },
      });
      await runtime.affiliates.scheduleApproval("order_1", new Date(Date.now() - 1000));
      await runtime.affiliates.approveDueCommissions();
      const { payout_ids } = (await post("payouts/run")).data;
      expect((await post("payouts", { payout_ids })).data.approved).toEqual(payout_ids);
      const { payouts } = await get("payouts");
      expect(payouts).toMatchObject([{ provider: "Sandbox", status: "PAID" }]);

      const sandbox = new SandboxPayouts({ secret: SECRET, isRefused: false });
      const returned = sandbox.sign(payouts[0].provider_ref, { state: "FAILED", reason: "LOST" });
      const path = "/hooks/moduler/payouts/sandbox";
      expect((await receive(path, { ...returned, headers: {} })).status).toBe(401);
      expect((await receive(path, returned)).status).toBe(200);
      expect((await get("payouts")).payouts).toMatchObject([
        { status: "FAILED", failure_reason: "LOST" },
      ]);
    });
  },
});
