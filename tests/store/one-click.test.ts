import { afterEach, beforeEach, expect, it } from "vitest";
import { ADDRESS, expectOk, TestStore } from "../support/index.js";

const EMAIL = "shopper@example.com";

let store: TestStore;
beforeEach(async () => {
  store = await TestStore.open();
});
afterEach(() => store?.close());

/** Signs a customer in, with an address and a card that they saved. */
const customer = async () => {
  const shopper = await store.signIn(EMAIL);
  const address = { ...ADDRESS, is_default_shipping: true };
  expectOk(await shopper.post("/store/account/addresses", address));
  const cart = await shopper.cart([{ sku: "MUG", quantity: 1 }]);
  await shopper.ship(cart.id);
  const placed = await shopper.pay(cart.id, "sandbox", true);
  expect(placed.data.status).toBe("PLACED");
  return shopper;
};
/** Prepares an order in one click. */
const prepare = async (quantity = 1) => {
  const shopper = await customer();
  const items = [{ variant_id: await store.variantId("MUG"), quantity }];
  const { data } = expectOk(await shopper.post("/store/one-click", { items }));
  const pay = () =>
    shopper.post(`/store/one-click/${data.cart.id}/pay`, { card_id: data.cards[0].id });
  return { shopper, items, ...data, pay };
};
/** What the bank took so far. */
const taken = () => [...store.bank.movements.keys()].filter((key) => key.startsWith("capture"));

it("signs in by email link, once, and shows the orders placed as a guest", async () => {
  const { shopper: guest } = store;
  const order = await guest.buy([{ sku: "MUG", quantity: 1 }], { email: EMAIL });
  expect((await guest.post("/store/sign-in", { email: EMAIL })).status).toBe(202);
  const [email] = await store.sent("customer_sign_in");
  const token = String(email!.sign_in_url).split("#token=")[1];
  const confirm = () => guest.post("/store/sign-in/confirm", { token });
  const session = await confirm();
  expect(session.status).toBe(200);
  expect((await confirm()).status).toBe(401);
  const { account } = (await guest.as(session.data.token).get("/store/account")).data;
  expect(account.orders.map(({ id }: { id: string }) => id)).toEqual([order.id]);
  expect((await guest.get("/store/account")).status).toBe(401);
});

it("buys again in one click, exactly once", async () => {
  const { cart, cards, items, pay } = await prepare(2);
  expect((await store.shopper.post("/store/one-click", { items })).status).toBe(401);
  expect(cart.total).toBe(36 + cart.shipping_total);
  expect(cards).toEqual([expect.objectContaining({ brand: "visa", last4: "4242" })]);
  await store.work();
  const before = taken().length;
  const answers = [...(await Promise.all([pay(), pay()])), await pay()];
  expect(answers.map(({ data }) => data.status)).toEqual(["PAID", "PAID", "PAID"]);
  expect(new Set(answers.map(({ data }) => data.order.number)).size).toBe(1);
  await store.work();
  expect(taken()).toHaveLength(before + 1);
});

it("asks for the bank's confirmation, then places the order", async () => {
  const { pay } = await prepare();
  store.bank.answer = "confirm";
  const first = await pay();
  expect(first.data).toEqual({
    ...{ status: "CONFIRMATION_REQUIRED", provider: "sandbox" },
    data: { ref: expect.any(String) },
  });
  expect((await pay()).data.status).toBe("CONFIRMATION_REQUIRED");
  store.bank.confirm(first.data.data.ref);
  expect((await pay()).data.status).toBe("PAID");
});

it("says why a card is refused, and lets the customer try again", async () => {
  const { pay } = await prepare();
  store.bank.answer = "decline";
  const refused = await pay();
  expect(refused.status).toBe(400);
  expect(refused.data.message).toContain("card_declined");
  store.bank.answer = "accept";
  expect((await pay()).data.status).toBe("PAID");
});

it("keeps cards and prepared orders private", async () => {
  const { shopper, cart, cards } = await prepare();
  const [{ id: card_id }] = cards;
  const other = await store.signIn("other@example.com");
  expect((await other.delete(`/store/cards/${card_id}`)).status).toBe(404);
  const stolen = await other.post(`/store/one-click/${cart.id}/pay`, { card_id });
  expect(stolen.status).toBe(404);
  expect((await shopper.delete(`/store/cards/${card_id}`)).status).toBe(204);
  expect((await shopper.get("/store/cards")).data.cards).toEqual([]);
});

it("detaches the cards of a person who is erased, and deletes old emails", async () => {
  await customer();
  const { privacy, retention } = store.features;
  await store.shopper.post("/store/sign-in", { email: "other@example.com" });
  const ref = await store.db.selectFrom("customer").select("id").executeTakeFirstOrThrow();
  expect(await store.features.cards.list(ref.id)).toHaveLength(1);
  await privacy.eraseNow(EMAIL);
  await store.work();
  const links = await store.db.selectFrom("payment_customer").selectAll().execute();
  expect(links).toEqual([]);
  const recent = await store.emails();
  expect(recent.length).toBeGreaterThan(0);
  await retention.run(new Date());
  expect(await store.emails()).toHaveLength(recent.length);
  await retention.run(new Date(Date.now() + 31 * 86_400_000));
  expect(await store.emails()).toEqual([]);
});
