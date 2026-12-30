import { setTimeout } from "node:timers/promises";
import { afterEach, beforeEach, expect, it } from "vitest";
import { hasFeature } from "@moduler/contracts";
import { expectOk, TestStore } from "../support/index.js";

const ADA = "ada@example.com";
const MUG = "sample-mug";
const NOTHING = { description: "", content: "", seo_title: null, seo_description: null };

let store: TestStore;
beforeEach(async () => {
  store = await TestStore.open();
});
afterEach(() => store?.close());

const handles = async () =>
  (
    await store.db
      .selectFrom("product")
      .select("handle")
      .where("status", "=", "PUBLISHED")
      .where("deleted_at", "is", null)
      .execute()
  ).map(({ handle }) => handle);
/** Adds a page. */
const addPage = async (path: string, content: string, status: "DRAFT" | "PUBLISHED") => {
  const texts = { en: { ...NOTHING, path, title: `About ${path}`, content } };
  const draft = { type: "PAGE", role: null, tags: [], hero_media_id: null, status, texts };
  return (await store.features.pages.save(draft as never, "test")).id;
};
/** Subscribes someone to the mug, as an order does. */
const subscribe = async (email = ADA) => {
  const shopper = await store.signIn(email);
  const cart = await shopper.cart([{ sku: "MUG", quantity: 1, interval_days: 30 }], { email });
  await shopper.ship(cart.id);
  const agreement = { cart_id: cart.id, mandate_text: "I agree" };
  expectOk(await shopper.post("/store/subscriptions/agreement", agreement));
  const { data } = await shopper.pay(cart.id, "sandbox", true);
  expect(data.status).toBe("PLACED");
  await store.work();
};
const subscription = () =>
  store.tables("subscriptions").selectFrom("subscription").selectAll().executeTakeFirstOrThrow();
const customers = () => store.db.selectFrom("customer").selectAll().execute();

it("turns modules, products and pages on and off, all in one command", async () => {
  const id = await addPage("story", "", "DRAFT");
  const mug = await store.db
    .selectFrom("product")
    .select("id")
    .where("handle", "=", MUG)
    .executeTakeFirstOrThrow();
  const about = { products: [mug.id], pages: ["/story"], modules: ["local/modules/reviews"] };
  expect(await store.command({ action: "turn", isOn: false, ...about })).toEqual([
    "local/modules/reviews is off",
    `The product "${MUG}" is a draft`,
    'The page "About story" is a draft',
  ]);
  expect(await handles()).not.toContain(MUG);
  expect(hasFeature(store.features.config, "reviews")).toBe(false);
  const on = { ...about, products: [MUG], pages: [id] };
  expect(await store.command({ action: "turn", isOn: true, ...on })).toHaveLength(3);
  expect(await handles()).toContain(MUG);
  expect((await store.features.pages.all()).find((page) => page.id === id)!.status).toBe(
    "PUBLISHED",
  );
});

it("turns modules on and off, and changes the theme", async () => {
  const bank = "local/modules/payment-sandbox";
  const isOn = async () =>
    (await store.features.modules.list()).find(
      ({ family, name }) => family === "payment" && name === "sandbox",
    )!.is_active;
  await store.change({ "checkout.oneClickBuy": false });
  expect(await store.command({ action: "turn", isOn: false, modules: [bank] })).toEqual([
    `${bank} is off`,
  ]);
  expect(await isOn()).toBe(false);
  await store.command({ action: "turn", isOn: true, modules: [bank] });
  expect(await isOn()).toBe(true);

  const { theme } = store.features.config;
  const refused = (command: object) =>
    expect(store.command({ action: "turn", isOn: true, ...command })).rejects;
  await refused({ theme: "unknown" }).toThrow('no theme "unknown"');
  await refused({ modules: ["local/modules/email-lost"] }).toThrow("email-lost");
  await refused({ features: ["orders"] }).toThrow();
  await refused({ isOn: false, theme }).toThrow("always shows one theme");
  expect(await store.command({ action: "turn", isOn: true, theme })).toEqual([
    `The store shows the theme ${theme}`,
  ]);
});

it("says what was done before something fails", async () => {
  const said: string[] = [];
  const turning = store.command({ action: "turn", isOn: false, products: [MUG, "lost"] }, said);
  await expect(turning).rejects.toThrow('no product "lost"');
  expect(said).toEqual([`The product "${MUG}" is a draft`]);
  expect(await handles()).not.toContain(MUG);
  const lost = store.command({ action: "turn", isOn: false, pages: ["lost"] });
  await expect(lost).rejects.toThrow('no page "lost"');
  await expect(store.command({ action: "destroy" })).rejects.toThrow();
});

it("removes a category: its products and what is under it stay", async () => {
  const { categories, products } = store.features;
  await addPage("gifts", "{{products:tableware}}", "PUBLISHED");
  await addPage("other", "{{products:cups}}", "PUBLISHED");
  expect(await store.command({ action: "remove", categories: ["tableware"] })).toEqual([
    'The category "tableware" is removed',
    'One level up now: "cups"',
    'The page "About us" shows this category: change its text',
    'The page "About gifts" shows this category: change its text',
  ]);
  const [cups, ...others] = await categories.list();
  expect([cups!.handle, cups!.parent_id, others]).toEqual(["cups", null, []]);
  expect(await handles()).toEqual(expect.arrayContaining([MUG, "sample-bowl", "sample-set"]));
  const { id } = (await store.shopper.get(`/store/products/by-handle/${MUG}`)).data;
  expect((await products.read(id)).category_ids).toEqual([cups!.id]);
  const again = store.command({ action: "remove", categories: ["tableware"] });
  await expect(again).rejects.toThrow("no category");
});

it("removes products and pages, and tells who has a subscription", async () => {
  await subscribe();
  const id = await addPage("story", "", "PUBLISHED");
  // A bundle holds it.
  const held = store.command({ action: "remove", products: [MUG] });
  await expect(held).rejects.toThrow("The bundle SET holds it");
  const about = { products: ["sample-set", MUG], pages: ["story"] };
  expect(await store.command({ action: "remove", ...about })).toEqual([
    'The product "sample-set" is removed',
    `The product "${MUG}" is removed`,
    expect.stringContaining("Subscriptions to it: 1."),
    'The page "About story" is removed',
  ]);
  expect(await handles()).not.toContain(MUG);
  expect((await store.features.pages.all()).filter((page) => page.id === id)).toEqual([]);
  // The store needs its terms, once they are published.
  await store.command({ action: "turn", isOn: true, pages: ["terms-of-sale"] });
  const removal = store.command({ action: "remove", pages: ["terms-of-sale"] });
  await expect(removal).rejects.toThrow("needs this page");
});

it("removes a customer with their subscriptions, and lets them come back", async () => {
  await subscribe();
  const [before] = await customers();
  const [line] = await store.command({ action: "remove", accounts: ["ADA@example.com"] });
  expect(line).toContain(`The customer ${ADA} is removed`);
  expect((await subscription()).status).toBe("CANCELLED");
  const again = store.command({ action: "remove", accounts: [ADA] });
  await expect(again).rejects.toThrow("Nobody has");
  // Two links that are made in the same second are the same one.
  await setTimeout(1000);
  const back = await store.signIn(ADA);
  const { account } = (await back.get("/store/account")).data;
  expect(account.email).toBe(ADA);
  const known = (await customers()).filter(({ deleted_at }) => !deleted_at);
  expect(known).toHaveLength(1);
  expect(known[0]!.id).not.toBe(before!.id);
});

it("erases a customer when it is asked, for good", async () => {
  await subscribe();
  const { id } = (await customers())[0]!;
  const [line] = await store.command({ action: "remove", accounts: [id], isErased: true });
  expect(line).toContain(`The data of ${ADA} is erased`);
  expect(await customers()).toMatchObject([
    { id, email: `${id}@erased.invalid`, first_name: null, subject_id: null },
  ]);
  expect((await subscription()).status).toBe("CANCELLED");
  const [request] = await store.db.selectFrom("privacy_request").selectAll().execute();
  expect(request).toMatchObject({ kind: "ERASE", completed_at: expect.any(Date) });
  const again = store.command({ action: "remove", accounts: [id] });
  await expect(again).rejects.toThrow("Nobody");
});

it("removes an operator, but never erases one, nor removes the last owner", async () => {
  const { email: owner } = await store.operator();
  const { email: manager, id } = await store.operator("MANAGER");
  const remove = (name: string, more = {}) =>
    store.command({ action: "remove", accounts: [name], ...more });
  await expect(remove(owner)).rejects.toThrow("needs an owner");
  await expect(remove(manager, { isErased: true })).rejects.toThrow("is an operator");
  await store.signIn(manager);
  await expect(remove(manager)).rejects.toThrow("an operator and a customer");
  expect(await remove(id)).toEqual([`The operator ${manager} is removed`]);
  expect((await store.features.operators.list()).map(({ email }) => email)).toEqual([owner]);
  expect((await customers()).map(({ email }) => email)).toEqual([manager]);
});

it("lists everything with the ids that the commands take", async () => {
  const { email } = await store.operator();
  await store.signIn(ADA);
  const types = ["category", "product", "page", "account", "module"];
  const lines = await store.command({ action: "list", types });
  expect(lines).toContainEqual(expect.stringMatching(`^prod_\\w+ +${MUG} +published +Sample mug$`));
  expect(lines).toContainEqual(expect.stringMatching(`^cus_\\w+ +${ADA} +customer$`));
  expect(lines).toContainEqual(expect.stringMatching(`^oper_\\w+ +${email} +owner +Operator$`));
  expect(lines).toContainEqual(expect.stringMatching(/ terms-of-sale +draft +legal +/));
  expect(lines).toContainEqual(expect.stringMatching(/^local\/modules\/reviews +on +Reviews$/));
  expect(types.every((type) => lines.includes(`${type}:`))).toBe(true);
});
