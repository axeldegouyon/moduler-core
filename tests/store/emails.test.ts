import { afterEach, beforeEach, expect, it } from "vitest";
import { type Operator, TestStore } from "../support/index.js";

const WORDS = {
  locale: "en",
  subject: "Thank you for order {order_number}",
  body: "Hi {first_name},\n\nOrder **{order_number}** costs {total_text}.",
  action: "See it",
};
const PATH = "/admin/emails";

let store: TestStore;
let manager: Operator;
beforeEach(async () => {
  store = await TestStore.open({ catalog: null });
  manager = await store.operator("MANAGER");
});
afterEach(() => store?.close());

const post = (rest: string, body: object, by = manager) => by.post(`${PATH}/${rest}`, body);
const read = async () => (await manager.get(`${PATH}/order_placed`)).data.email;
/** Sends the email of an order. */
const order = async (locale: string, key: string) => {
  await store.features.emails.send(store.db, {
    ...{ template: "order_placed", to: "shopper@example.com", locale, idempotencyKey: key },
    data: { order_number: 7, first_name: "Anna", total_text: "10 €" },
  });
  await store.work();
  return store.inbox.messages.at(-1)!;
};

it("sends the words of the operator, in their language only", async () => {
  expect((await post("order_placed", { ...WORDS, updated_at: null })).status).toBe(200);
  expect((await order("en", "one")).text).toContain("Hi Anna,\n\nOrder 7 costs 10 €.");
  expect((await order("fr", "two")).subject).toBe("Votre commande 7 est confirmée");
  const { emails } = (await manager.get(PATH)).data;
  expect(emails).toHaveLength(23);
  expect(emails[0]).toMatchObject({ template: "order_placed", changed: ["en"] });
  expect(emails[0].subject).toBe(WORDS.subject);
});

it("sends an email once, and again when the service was down", async () => {
  await order("en", "one");
  await order("en", "one");
  expect(store.inbox.messages).toHaveLength(1);
  store.inbox.isDown = true;
  await order("en", "two");
  expect(store.inbox.messages).toHaveLength(1);
  expect(await store.emails("shopper@example.com")).toMatchObject([
    { status: "SENT", data: {} },
    { status: "PENDING", data: { order_number: 7 } },
  ]);
  store.inbox.isDown = false;
  await store.work(true);
  expect(store.inbox.messages).toHaveLength(2);
});

it("goes back to the default words", async () => {
  const usual = await read();
  const { subject } = usual.texts.en.default;
  expect(usual.texts.en).toMatchObject({ updated_at: null, subject });
  await post("order_placed", { ...WORDS, updated_at: null });
  const { updated_at } = (await read()).texts.en;
  await manager.call("DELETE", `${PATH}/order_placed`, { locale: "en", updated_at });
  expect(await read()).toEqual(usual);
  expect((await order("en", "three")).subject).toBe("Your order 7 is confirmed");
});

it("does not undo the work of someone else", async () => {
  await post("order_placed", { ...WORDS, updated_at: null });
  expect((await post("order_placed", { ...WORDS, updated_at: null })).status).toBe(409);
  const { updated_at } = (await read()).texts.en;
  const save = (subject: string) => post("order_placed", { ...WORDS, subject, updated_at });
  expect((await save("First")).status).toBe(200);
  expect((await save("Second")).status).toBe(409);
  expect((await read()).texts.en.subject).toBe("First");
});

it("refuses an email that could not be sent well", async () => {
  const cases: [object, string][] = [
    [{ body: "Thank you" }, "The text must show {order_number}"],
    [{ body: `${WORDS.body} {coupon}` }, "This email has no value {coupon}"],
    [{ body: `${WORDS.body} {first name}` }, "This email has no value {first name}"],
    [{ subject: "{first_name}, thank you" }, "{first_name} can be missing"],
    [{ action: null }, "Write the text of the button"],
    [{ action: "Order {order_number}" }, "The button cannot show a value"],
    [{ locale: "de" }, "The store has no language de"],
  ];
  for (const [change, message] of cases) {
    const answer = await post("order_placed", { ...WORDS, ...change, updated_at: null });
    expect([change, answer.status]).toEqual([change, 400]);
    expect(answer.data.message).toContain(message);
  }
  expect((await read()).texts.en.updated_at).toBeNull();
});

it("shows and tests an email without saving it", async () => {
  const { data } = await post("order_placed/preview", WORDS);
  expect(data.subject).toBe("Thank you for order 1001");
  expect(data.html).toContain("<strong>1001</strong>");
  expect((await post("order_placed/try", WORDS)).data).toEqual({ to: manager.email });
  await store.work();
  const [email] = store.inbox.messages;
  expect(email).toMatchObject({ to: manager.email, subject: "Thank you for order 1001" });
  expect((await read()).texts.en.updated_at).toBeNull();
});

it("is for managers, and leaves a trace of each change", async () => {
  const support = await store.operator("SUPPORT");
  expect((await post("order_placed", WORDS, support)).status).toBe(403);
  await post("order_placed/preview", WORDS);
  await post("order_placed", { ...WORDS, updated_at: null });
  const owner = await store.operator();
  const { changes } = (await owner.get("/admin/logs/changes?q=emails")).data;
  expect(
    changes.map((entry: Record<string, string>) => [
      entry.action,
      entry.outcome,
      entry.actor_email,
    ]),
  ).toEqual([
    [expect.stringContaining("emails"), "DONE", manager.email],
    [expect.stringContaining("emails"), "REFUSED", support.email],
  ]);
  expect(JSON.stringify(changes)).toContain("order_placed");
});

it("sends the message of a visitor to the store, once, and does not keep it", async () => {
  const message = {
    ...{ name: "Anna", email: "anna@example.com", message: "Where is it?", locale: "en" },
    request_id: "4b3a1f0e-6a53-4a4e-9f0f-111111111111",
  };
  for (let click = 0; click < 2; click++) {
    expect((await store.shopper.post("/store/contact-messages", message)).status).toBe(204);
  }
  await store.work();
  expect(store.inbox.messages).toHaveLength(1);
  expect(store.inbox.messages[0]).toMatchObject({ template: "contact_message" });
  expect(store.inbox.messages[0]!.text).toContain("Where is it?");
  expect(JSON.stringify(await store.emails())).not.toContain("Where is it?");
});
