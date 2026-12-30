import { defineModule, type InstalledModule, type ScriptContext, z } from "@moduler/contracts";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { expectOk, type Operator, SETUP, TestStore, THEMES } from "../support/index.js";

const FOLDER = "local/modules/email-post";
const KEY = "a-key-that-nobody-reads";

/** A service with an account, a table and the scripts that make and delete it. */
const post = {
  definition: defineModule({
    ...{ family: "email", name: "post", title: "Post", secrets: ["key"] },
    optionalSecrets: ["other"],
    settings: z.strictObject({
      sender: z.string().min(3),
      copy: z.string().nullable().default(null),
    }),
  }),
  create: () => ({ send: async () => undefined }),
  install: async ({ data, query }: ScriptContext) => {
    await data.add();
    await query("create table if not exists letter (id text primary key)");
  },
  remove: async ({ data, keepsData }: ScriptContext) => {
    if (!keepsData) await data.remove();
  },
} as unknown as InstalledModule;

let store: TestStore;
let owner: Operator;
beforeEach(async () => {
  store = await TestStore.open({
    ...{ modules: [post], themes: THEMES },
    answers: { setup: { ...SETUP, theme: "linen" } },
  });
  owner = await store.operator();
});
afterEach(() => store?.close());

const get = async (path: string) => expectOk(await owner.get(`/admin/${path}`)).data;
const send = (path: string, body: object = {}) => owner.post(`/admin/${path}`, body);
const visible = async () => (await store.shopper.get("/store/config")).data;
const moduleOf = async (family: string, name: string) =>
  (await get("modules")).modules.find(
    (one: { family: string; name: string }) => one.family === family && one.name === name,
  );
const ACCOUNT = { is_active: true, settings: { sender: "Shop" }, secrets: { key: KEY } };

it("shows the modules without their keys, to owners only", async () => {
  expectOk(await send("modules/email/post", ACCOUNT));
  expect(await moduleOf("email", "post")).toMatchObject({
    ...{ title: "Post", folder: FOLDER, is_active: true, values: { sender: "Shop" } },
    secrets: [
      { name: "key", isRequired: true, is_set: true },
      { name: "other", isRequired: false, is_set: false },
    ],
    problems: [],
  });
  // One email service at a time.
  expect((await moduleOf("email", "inbox")).is_active).toBe(false);
  expect(JSON.stringify([await get("modules"), await visible()])).not.toContain(KEY);
  const rows = await store.db.selectFrom("store_module").selectAll().execute();
  expect(JSON.stringify(rows)).not.toContain(KEY);
  const manager = await store.operator("MANAGER");
  for (const path of ["modules", "setup", "themes", "packages"]) {
    expect((await manager.get(`/admin/${path}`)).status).toBe(403);
    expect((await manager.post(`/admin/${path}`)).status).toBe(403);
  }
});

it("refuses an account that is not complete, and keeps the keys that are not sent", async () => {
  const url = "modules/email/post";
  const wrong = await send(url, { ...ACCOUNT, settings: { sender: "S" } });
  expect([wrong.status, wrong.data.message]).toEqual([400, expect.stringContaining("sender")]);
  const noKey = await send(url, { ...ACCOUNT, secrets: {} });
  expect([noKey.status, noKey.data.message]).toEqual([400, "key: is required"]);
  expectOk(await send(url, ACCOUNT));
  expectOk(await send(url, { is_active: true, settings: { sender: "Renamed" } }));
  expect(await moduleOf("email", "post")).toMatchObject({
    ...{ problems: [], values: { sender: "Renamed" } },
  });
  expect((await send("modules/email/unknown", { is_active: true })).status).toBe(404);
  const log = JSON.stringify(await get("logs/changes?q=modules"));
  expect(log).toContain("sender changed");
  expect(log).not.toContain("Renamed");
});

it("turns a payment off at once, and still refunds what it took", async () => {
  const offered = async () =>
    ((await visible()).modules as { family: string; name: string }[])
      .filter(({ family }) => family === "payment")
      .map(({ name }) => name)
      .sort();
  const order = await store.shopper.buy([{ sku: "MUG", quantity: 1 }], { provider: "sandbox" });
  await store.work();
  const { id } = await store.shopper.cart([{ sku: "MUG", quantity: 1 }]);
  await store.shopper.ship(id);
  expect(await offered()).toEqual(["sandbox", "system"]);
  await store.change({ "checkout.oneClickBuy": false });
  expectOk(await send("modules/payment/sandbox", { is_active: false }));
  expect(await offered()).toEqual(["system"]);
  const refused = await store.shopper.post(`/store/carts/${id}/payment`, { provider: "sandbox" });
  expect(refused.status).toBe(400);
  expectOk(await send(`orders/${order.id}/refunds`, { amount: 5, key: "one" }));
  await store.work();
  expect([...store.bank.movements.values()].at(-1)).toBe(-5);
  const last = await send("modules/payment/system", { is_active: false });
  expect([last.status, last.data.message]).toEqual([
    400,
    expect.stringContaining("another payment"),
  ]);
});

it("moves a country, adds a region and removes another", async () => {
  const [fr, be] = SETUP.regions!;
  const { setup } = await get("setup");
  const save = (changes: object) => send("setup", { ...setup, ...changes });
  const world = { ...be, id: "world", name: "World", currency: "usd", defaultLocale: "en" };
  const regions = [
    { ...fr, countries: ["fr", "be"], vatRates: { fr: 20, be: 12 } },
    { ...world, countries: ["us"], vatRates: { us: 0 }, paymentProviders: ["system"] },
  ];
  expectOk(await save({ regions, locales: ["en", "fr"] }));
  const shown = (await visible()).regions as {
    id: string;
    currency: string;
    countries: string[];
  }[];
  expect(shown.map(({ id, currency, countries }) => [id, currency, countries])).toEqual([
    ["fr", "eur", ["fr", "be"]],
    ["world", "usd", ["us"]],
  ]);
  const cart = await store.shopper.cart([{ sku: "MUG", quantity: 1 }], {
    ...{ country: "be", locale: "fr" },
  });
  // The prices include the VAT.
  expect(cart).toMatchObject({ item_total: 20, currency: "eur" });
  const twice = await save({
    regions: [fr, { ...world, countries: ["fr"], vatRates: { fr: 1 } }],
  });
  expect([twice.status, twice.data.message]).toEqual([
    400,
    expect.stringContaining("fr already belongs to another region"),
  ]);
  expect((await save({ preparing: ["ja"] })).data.message).toContain("does not speak ja");
});

it("shows another theme, and only one that it has", async () => {
  const shown = async () =>
    (await get("themes")).themes
      .filter(({ isUsed }: { isUsed: boolean }) => isUsed)
      .map(({ name }: { name: string }) => name);
  expect(await shown()).toEqual(["linen"]);
  expect((await send("themes", { name: "unknown" })).status).toBe(400);
  expect((await send("themes", { name: "slate" })).status).toBe(204);
  expect(await shown()).toEqual(["slate"]);
  const { setup } = await get("setup");
  expect((await send("setup", { ...setup, theme: "linen" })).status).toBe(400);
});

it("opens a language once its pages and its texts are ready", async () => {
  const { setup } = await get("setup");
  const save = (changes: object) => send("setup", { ...setup, ...changes });
  const locales = [...setup.locales, "de"];
  const early = await save({ locales });
  expect([early.status, early.data.message]).toEqual([
    400,
    expect.stringMatching(/de cannot be opened yet.*terms.*home\.title/),
  ]);
  expectOk(await save({ preparing: ["de"] }));
  expect((await visible()).locales).toEqual(setup.locales);
  const german = async () =>
    (await get("setup")).languages.find(({ locale }: { locale: string }) => locale === "de");
  const { texts, pages, products, isLive } = await german();
  expect({ products, isLive }).toEqual({ products: 3, isLive: false });

  const words = Object.fromEntries((texts as string[]).map((name) => [name, "Text"]));
  expectOk(await send("shop", { texts: { de: words } }));
  const known = (await store.features.pages.all()).filter(({ role }) => role);
  for (const role of pages as string[]) {
    const page = known.find((one) => one.role === role);
    const own = Object.fromEntries(
      (page?.texts ?? []).map(({ locale, path, title, content }) => [
        locale,
        { path, title, content },
      ]),
    );
    const body = {
      ...{ type: "PAGE", status: "PUBLISHED", role },
      texts: { ...own, de: { title: role, path: `${role}-de`, content: "Text" } },
      ...(page && { updated_at: page.updated_at.toISOString() }),
    };
    expectOk(await send(page ? `pages/${page.id}` : "pages", body));
  }
  expect(await german()).toMatchObject({ texts: [], pages: [] });
  expectOk(await save({ locales }));
  expect((await visible()).locales).toEqual(locales);
});

it("turns modules on and off without their account, as a command does", async () => {
  expectOk(await send("modules/email/post", ACCOUNT));
  const turn = (name: string, isOn: boolean) =>
    store.features.modules.turn(`local/modules/${name}`, isOn, null);
  const isOn = async (name: string) => (await moduleOf("email", name)).is_active;
  expect(await isOn("none")).toBe(false);
  expect(await turn("email-none", true)).toEqual(["email:post: turned off"]);
  expect([await isOn("none"), await isOn("post")]).toEqual([true, false]);
  expect(await turn("email-post", true)).toContain("email:post: turned on");
  expect(await moduleOf("email", "post")).toMatchObject({
    ...{ is_active: true, problems: [], values: { sender: "Shop" } },
  });
  await expect(turn("email-other", true)).rejects.toThrow("no local");
  expect((await send("modules/email/none", { is_active: false })).status).toBe(400);
  expect((await send("modules/payment/none", { is_active: true })).status).toBe(400);
  expect(await moduleOf("payment", "none")).toBeUndefined();
});

it("removes a module with its data, or keeps it for the day it comes back", async () => {
  expectOk(await send("modules/email/post", ACCOUNT));
  const command = (keepsData: boolean) =>
    store.command({ action: "remove-packages", folders: [FOLDER], keepsData });
  await expect(command(false)).rejects.toThrow("works with");
  await store.db
    .insertInto("module_email_post.letter" as never)
    .values({ id: "1" } as never)
    .execute();
  await store.features.modules.turn(FOLDER, false, null);
  const letters = () =>
    store.db
      .selectFrom("module_email_post.letter" as never)
      .selectAll()
      .execute();
  const isKeySet = async () => (await moduleOf("email", "post")).secrets[0].is_set;

  expect(await command(true)).toEqual([`The data of ${FOLDER} is kept`]);
  await store.deployAgain();
  expect([await isKeySet(), await letters()]).toEqual([true, [{ id: "1" }]]);

  expect(await command(false)).toEqual([`The data of ${FOLDER} is deleted`]);
  expect(await isKeySet()).toBe(false);
  await expect(letters()).rejects.toThrow("does not exist");
  // It can come back: its table is empty then.
  await store.deployAgain();
  expect(await letters()).toEqual([]);
  const other = store.features.packageScripts.remove("local/modules/other", false);
  await expect(other).rejects.toThrow("no local");
});

it("undoes the script of a module that fails, and names it", async () => {
  const install = async ({ query }: { query: (sql: string) => Promise<unknown> }) => {
    await query("create table half (id text)");
    throw new Error("no luck");
  };
  const server = await store.another({
    modules: [{ ...post, install } as unknown as InstalledModule],
  });
  await expect(server.features.packageScripts.install()).rejects.toThrow(
    "local/modules/email-post/install: no luck",
  );
  await expect(
    store.db
      .selectFrom("module_email_post.half" as never)
      .selectAll()
      .execute(),
  ).rejects.toThrow("does not exist");
});

it("deletes the texts and the pictures that only the removed theme shows", async () => {
  const remove = () => store.features.packageScripts.remove("local/themes/slate", false);
  await store.features.setup.useTheme("slate", "test");
  await store.features.shopTexts.save(
    { texts: { en: { "slate.note": "Ours", "home.title": "Ours" } }, pictures: {} },
    "test",
  );
  await expect(remove()).rejects.toThrow("works with");
  await store.features.setup.useTheme("linen", "test");
  await store.command({ action: "remove-packages", folders: ["local/themes/slate"] });
  expect((await store.features.shopTexts.published("en")).texts).toEqual({ "home.title": "Ours" });
  const names = await store.db.selectFrom("shop_text").select("name").execute();
  expect(names).toEqual([{ name: "home.title" }]);
});

it("never hides a page of the store behind a page of its own", async () => {
  const { pages } = store.features;
  const turn = (isOn: boolean) =>
    store.features.modules.turn("local/modules/affiliates", isOn, null);
  const text = { title: "Partners", description: "", content: "Ours", path: "afiliados" };
  const texts = { en: { ...text, seo_title: null, seo_description: null } };
  const about = { status: "DRAFT" as const, role: null, tags: [], hero_media_id: null, texts };
  await expect(pages.save({ type: "PAGE", ...about }, "test")).rejects.toThrow("uses");
  await turn(false);
  const { id } = await store.features.pages.save({ type: "PAGE", ...about }, "test");
  await expect(turn(true)).rejects.toThrow('needs the address "afiliados"');
  await store.features.pages.remove(id);
  await turn(true);
});

it("changes nothing at the next deployment", async () => {
  expectOk(await send("modules/email/post", { ...ACCOUNT, is_active: false }));
  await store.change({ "identity.name": "Renamed" });
  await store.deployAgain();
  expect((await moduleOf("email", "post")).is_active).toBe(false);
  expect((await visible()).identity.name).toBe("Renamed");
});

it("reaches a service that is turned on without a restart, on every server", async () => {
  const create = vi.fn(() => ({ send: async () => undefined }));
  const modules = [{ ...post, create } as unknown as InstalledModule];
  const other = await store.another({ modules });
  await store.features.modules.save("email", "post", ACCOUNT, null);
  await vi.waitFor(() =>
    expect(other.features.state.modules.find(({ name }) => name === "post")?.is_active).toBe(true),
  );
});
