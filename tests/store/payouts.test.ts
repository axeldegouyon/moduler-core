import { afterEach, beforeEach, expect, it } from "vitest";
import { TestStore } from "../support/index.js";

const CREATOR = "creator@example.com";

let store: TestStore;
beforeEach(async () => {
  store = await TestStore.open();
});
afterEach(() => store?.close());

it("locks what needs saved cards, and offers what can pay affiliates", async () => {
  const owner = await store.operator();
  const settingOf = async (key: string) =>
    (await owner.get("/admin/settings")).data.settings.find(
      (one: { key: string }) => one.key === key,
    );
  const moduleOf = async (name: string) =>
    (await owner.get("/admin/modules")).data.modules.find(
      (one: { family: string; name: string }) => one.family === "feature" && one.name === name,
    );
  const { fields } = await moduleOf("affiliates");
  expect(fields.find(({ key }: { key: string }) => key === "payoutProviders")).toMatchObject({
    ...{ options: ["sandbox"], titles: { sandbox: "Sandbox" } },
  });
  expect((await settingOf("checkout.oneClickBuy")).locked).toBeNull();
  await store.change({ "checkout.oneClickBuy": false });
  await store.turn("payment", "sandbox", false);
  expect((await settingOf("checkout.oneClickBuy")).locked).toBe("NEEDS_CARDS");
  expect(await moduleOf("subscriptions")).toMatchObject({ needs: ["cards"] });
  const values = { "checkout.oneClickBuy": true };
  const refused = await owner.post("/admin/settings", { values });
  expect(refused.status).toBe(400);
  expect(refused.data.message).toContain("needs a payment that keeps cards");
});

it("pays an affiliate, and gives back what the provider returns", async () => {
  const owner = await store.operator();
  const affiliate = { handle: "creator", display_name: "Creator", contact_email: CREATOR };
  const { id } = (await owner.post("/admin/affiliates", affiliate)).data;
  const portal = await store.signIn(CREATOR, "affiliate");
  const me = async () => (await portal.get("/store/affiliates/me")).data;
  expect((await me()).payout_method).toMatchObject({
    available: [{ name: "sandbox", title: "Sandbox", asks_email: true }],
    provider: null,
  });
  const choose = (provider: string) =>
    portal.post("/store/affiliates/me/payout-method", { provider, email: "pay@example.com" });
  expect((await choose("paypal")).status).toBe(400);
  expect((await choose("sandbox")).data).toEqual({ url: null });
  expect((await me()).payout_method).toMatchObject({
    ...{ provider: "Sandbox", ready: true, account: "p…@example.com" },
  });

  const cart = await store.shopper.cart([{ sku: "MUG", quantity: 2 }]);
  await store.features.carts.choose(cart.id, "affiliates", { id });
  await store.shopper.ship(cart.id);
  await store.shopper.pay(cart.id, "sandbox");
  await store.work();
  const { commissions } = store.own("affiliates");
  await commissions.approveDue();
  expect((await owner.post("/admin/affiliates/payouts/run")).data.payout_ids).toEqual([]);
  await store
    .tables("affiliates")
    .updateTable("commission_entry")
    .set({ approve_after: new Date(Date.now() - 1000) })
    .execute();
  await commissions.approveDue();
  const { payout_ids } = (await owner.post("/admin/affiliates/payouts/run")).data;
  expect(payout_ids).toHaveLength(1);
  // Two clicks at the same time pay once.
  const approve = () => owner.post("/admin/affiliates/payouts", { payout_ids });
  const approved = await Promise.all([approve(), approve()]);
  expect(approved.flatMap(({ data }) => data.approved)).toEqual(payout_ids);
  await store.work();
  const payouts = async () => (await owner.get("/admin/affiliates/payouts")).data.payouts;
  const [paid] = await payouts();
  expect(paid).toMatchObject({ provider: "Sandbox", status: "PAID" });

  const back = { state: "FAILED" as const, reason: "LOST" };
  const { rawBody, headers } = store.bank.payouts.sign(paid.provider_ref, back);
  const path = "/hooks/payouts/sandbox";
  expect((await store.shopper.post(path, rawBody)).status).toBe(404);
  expect((await store.shopper.post(path, rawBody, headers)).status).toBe(200);
  expect(await payouts()).toMatchObject([{ status: "FAILED", failure_reason: "LOST" }]);
  // What was not paid is due again.
  expect((await owner.post("/admin/affiliates/payouts/run")).data.payout_ids).toHaveLength(1);
});
