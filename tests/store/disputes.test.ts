import { afterEach, beforeEach, expect, it } from "vitest";
import { SandboxPayments } from "../support/bank/server.js";
import { expectOk, TestStore } from "../support/index.js";

const HOUR = 3_600_000;
const PATH = "/hooks/payment/sandbox";

let store: TestStore;
beforeEach(async () => {
  store = await TestStore.open();
});
afterEach(() => store?.close());

/** Buys a mug that an affiliate recommended, whose commission can be approved at once. */
const buyWithCommission = async () => {
  const { features, db, shopper } = store;
  const id = await store.own("affiliates").affiliates.save(null, {
    ...{ handle: "partner", display_name: "Partner", contact_email: "partner@example.com" },
    ...{ commission_rate: 0.1 },
  });
  const cart = await shopper.cart([{ sku: "MUG", quantity: 2 }]);
  await features.carts.choose(cart.id, "affiliates", { id });
  await shopper.ship(cart.id);
  const { order } = expectOk(await shopper.pay(cart.id, "sandbox")).data;
  await store.work();
  const payment = await db
    .selectFrom("payment")
    .select(["provider_ref", "amount"])
    .where("order_id", "=", order.id)
    .executeTakeFirstOrThrow();
  await store
    .tables("affiliates")
    .updateTable("commission_entry")
    .set({ approve_after: new Date(0) })
    .execute();
  return { order, ref: payment.provider_ref!, total: payment.amount };
};
type Status = "OPEN" | "WON" | "LOST";
/** The bank tells of a dispute. */
const tell = async (ref: string, status: Status, amount: number, at = new Date()) => {
  const { rawBody, headers } = store.bank.signDispute(
    { ref, status, amount, currencyCode: "eur" },
    at,
  );
  const answer = await store.shopper.post(PATH, rawBody, headers);
  await store.work();
  return answer.status;
};
const commissions = () =>
  store.tables("affiliates").selectFrom("commission_entry").selectAll().execute();
const alerts = async () =>
  (await store.sent("operator_alert")).map(({ title, description }) => `${title}: ${description}`);

it("alerts with the deadline, holds the commission, then releases it", async () => {
  const { order, ref } = await buyWithCommission();
  const { commissions: ledger } = store.own("affiliates");
  const [entry] = await commissions();
  expect(await tell(ref, "OPEN", 10)).toBe(200);
  await ledger.approveDue();
  expect(await commissions()).toMatchObject([
    { status: "PENDING", is_held: true, amount: entry!.amount },
  ]);
  const manager = await store.operator("MANAGER");
  const { disputes } = (await manager.get("/admin/disputes?open=true")).data;
  expect(disputes).toMatchObject([
    { order_number: order.order_number, amount: 10, status: "OPEN" },
  ]);
  const titles = await store.alerts();
  expect(titles).toHaveLength(1);

  const later = (seconds: number) => new Date(Date.now() + seconds * 1000);
  await tell(ref, "WON", 10, later(10));
  // A message that was late does not open the dispute again.
  await tell(ref, "OPEN", 10, later(5));
  expect((await manager.get("/admin/disputes?open=true")).data.count).toBe(0);
  await ledger.approveDue();
  expect(await commissions()).toMatchObject([
    { status: "APPROVED", is_held: false, amount: entry!.amount },
  ]);
});

it("cancels the commission of a lost dispute, whatever is refunded later", async () => {
  const { order, ref, total } = await buyWithCommission();
  const [entry] = await commissions();
  await tell(ref, "OPEN", total);
  await tell(ref, "LOST", total / 2, new Date(Date.now() + 10_000));
  const left = async () => (await commissions()).reduce((sum, { amount }) => sum + amount, 0);
  expect(await left()).toBeCloseTo(entry!.amount / 2, 1);
  // The bank took the money: the store gives nothing back, and cannot give more than what is left.
  const { payments } = await store.features.orderDesk.read(order.id);
  expect(payments).toMatchObject([{ refunded: 0 }]);
  await store.features.disputes.remind(new Date(Date.now() + 6 * 24 * HOUR));
  expect((await store.alerts()).filter((title) => title.includes("deadline"))).toEqual([]);
});

it("reminds before the deadline, once", async () => {
  const { ref } = await buyWithCommission();
  await tell(ref, "OPEN", 10);
  const before = (await store.alerts()).length;
  const { disputes } = store.features;
  await disputes.remind(new Date());
  expect(await store.alerts()).toHaveLength(before);
  const late = new Date(Date.now() + 6 * 24 * HOUR);
  await disputes.remind(late);
  expect(await store.alerts()).toHaveLength(before + 1);
});

it("refuses forged messages, and those of a payment that the store does not have", async () => {
  const { ref } = await buyWithCommission();
  const forger = new SandboxPayments({ answer: "accept", secret: "another secret" });
  const { rawBody, headers } = forger.signDispute({
    ...{ ref, status: "OPEN" as const, amount: 10, currencyCode: "eur" },
  });
  expect((await store.shopper.post(PATH, rawBody, headers)).status).toBe(404);
  expect((await store.shopper.post("/hooks/payment/unknown", rawBody, headers)).status).toBe(404);
  const { count } = await store.features.disputes.list({ open: false, limit: 10, offset: 0 });
  expect(count).toBe(0);
});

it("keeps a dispute about an unknown payment, and lets a manager close it", async () => {
  expect(await tell("pay_elsewhere|10|eur", "OPEN", 10)).toBe(200);
  const [dispute] = await store.db.selectFrom("payment_dispute").selectAll().execute();
  expect(dispute!.order_id).toBeNull();
  const support = await store.operator("SUPPORT");
  const manager = await store.operator("MANAGER");
  const path = `/admin/disputes/${dispute!.id}`;
  expect((await support.post(path, { status: "WON" })).status).toBe(403);
  expect((await manager.post(path, { status: "WON" })).status).toBe(204);
  expect((await manager.post(path, { status: "LOST" })).status).toBe(400);
  expect(await store.db.selectFrom("payment_dispute").selectAll().execute()).toMatchObject([
    { status: "WON", closed_by: manager.id },
  ]);
  expect((await alerts()).join()).not.toContain("undefined");
});
