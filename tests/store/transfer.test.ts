import { mkdtemp, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type {
  StoreFileInputOf,
  StoreFileOf,
  StoreFileType,
} from "../../packages/core/src/platform/store-file.js";
import { exportStoreFile, importStoreFiles } from "../../packages/core/src/testing.js";
import sharp from "sharp";
import { afterEach, beforeEach, expect, it } from "vitest";
import { CATALOG, TestStore } from "../support/index.js";

const ADA = "ada@example.com";
const HOME = {
  ...{ firstName: "Ada", lastName: "Martin", company: "", address1: "3 Example Street" },
  ...{ address2: "", postalCode: "75002", city: "Paris", province: "", country: "fr", phone: "" },
  isDefault: true,
};
const PERSON = {
  ...{ email: ADA, firstName: "Ada", lastName: "Martin", phone: "+33600000000", locale: "fr" },
  marketing: { agreedAt: "2026-01-02T03:04:05.000Z", policyVersion: "3" },
  addresses: [HOME],
};
const EMPTY = { description: "", content: "" };
const ABOUT = {
  ...{ type: "PAGE" as const, published: true, role: null, tags: ["story"] },
  hero: "picture-of-a-mug",
  publishedAt: "2025-05-06T07:08:09.000Z",
  texts: {
    en: {
      ...{ ...EMPTY, path: "our-story", title: "Our story" },
      content: "![](media:picture-of-a-mug)",
    },
    fr: { ...EMPTY, path: "notre-histoire", title: "Notre histoire", seoTitle: "Qui sommes-nous" },
  },
};
/** A variant that no product of the sample catalog has. */
const OWN = {
  ...{ sku: "TWO", title: "Two", prices: { eur: 1 } },
  modules: { physical: { weightG: 10 } },
};

let store: TestStore;
let folder: string;
beforeEach(async () => {
  store = await TestStore.open({ catalog: null });
  folder = await mkdtemp(join(tmpdir(), "moduler-transfer-"));
  const picture = { create: { width: 8, height: 4, channels: 3 as const, background: "red" } };
  await writeFile(join(folder, "mug.png"), await sharp(picture).png().toBuffer());
});
afterEach(async () => {
  await store?.close();
  await rm(folder, { recursive: true, force: true });
});

/** Writes the lists of a type in a file, and imports it. */
const load = async <Type extends StoreFileType>(
  type: Type,
  lists: Omit<StoreFileInputOf<Type>, "type">,
) => {
  const path = join(folder, `input-${type}.json`);
  await writeFile(path, JSON.stringify({ type, ...lists }));
  const [report] = await importStoreFiles(store.core, [{ path, type }]);
  return report!;
};
const save = async <Type extends StoreFileType>(type: Type, name = `${type}.json`) => {
  const path = join(folder, name);
  const report = await exportStoreFile(store.core, { type, path });
  const content = JSON.parse(await readFile(path, "utf8")) as StoreFileOf<Type>;
  return { path, report, content };
};
const customers = () => store.db.selectFrom("customer").selectAll().orderBy("email").execute();

it("gives back everything that it was given", async () => {
  const [mug, ...others] = CATALOG.products;
  const seo = {
    en: { path: "a-mug", title: "A mug to keep" },
    fr: { path: "une-tasse", description: "Une tasse" },
  };
  const categories = [
    { ...CATALOG.categories[0]!, published: false, seo },
    { ...CATALOG.categories[1]!, description: "To drink" },
  ];
  const large = { sku: "D-L", title: "Large", options: { Size: "Large" }, prices: { eur: 3 } };
  const products = [
    { ...mug!, images: ["mug.png", "https://example.com/mug.webp"], seo },
    ...others,
    { handle: "draft", title: "Draft", published: false, variants: [large] },
  ] as NonNullable<StoreFileInputOf<"product">["products"]>;
  const attributes = CATALOG.attributes as StoreFileInputOf<"product">["attributes"];
  const words = { fr: { ...CATALOG.words.fr, Size: "Taille", Large: "Grande" } };
  const pictures = [
    { id: "picture-of-a-mug", file: "mug.png", name: "A mug", alt: { en: "A red mug" } },
  ];
  expect(await load("category", { categories })).toEqual({
    ...{ type: "category", done: { categories: { created: 2, updated: 0 } }, leftOut: [] },
  });
  expect(await load("product", { attributes, words, products })).toEqual({
    ...{ type: "product", done: { products: { created: 4, updated: 0 } }, leftOut: [] },
  });
  expect((await load("page", { pages: [ABOUT], pictures })).done.pages!.created).toBe(1);

  const product = await save("product", "first.json");
  const category = await save("category", "first-categories.json");
  const page = await save("page", "first-pages.json");
  const reports = [product, category, page].flatMap(({ report }) => report.leftOut);
  expect(reports).toEqual([]);
  expect((await stat(product.path)).mode & 0o077).toBe(0);
  const byHandle = <T extends { handle: string }>(list: T[]) =>
    [...list].sort((a, b) => (a.handle < b.handle ? -1 : 1));
  expect(category.content.categories).toMatchObject(byHandle(categories));
  const [copied, address] = product.content.products.find(({ handle }) => handle === mug!.handle)!
    .images as [string, string];
  expect(address).toBe("https://example.com/mug.webp");
  expect(copied).toMatch(/^first-pictures\/.+\.webp$/);
  expect(product.content.words).toEqual(words);
  expect(page.content.pages.find(({ texts }) => texts.en?.path === "our-story")).toEqual({
    ...ABOUT,
    hero: expect.any(String),
    texts: { ...ABOUT.texts, en: { ...ABOUT.texts.en, content: expect.any(String) } },
  });
  const [picture] = page.content.pictures;
  // It is the one of the product, which came first with its name.
  expect(picture).toMatchObject({ name: "mug.png", alt: { en: "A red mug" } });
  expect(picture!.file).toMatch(/^first-pages-pictures\/.+\.webp$/);
  expect(JSON.stringify(page.content.pages)).toContain(`![](media:${picture!.id})`);

  // The same store again, in the wrong order: nothing is there twice, and nothing changes.
  const again = await importStoreFiles(store.core, [page, product, category]);
  const updated = (count: number) => ({ created: 0, updated: count });
  expect(again.map(({ done, leftOut }) => ({ ...done, leftOut }))).toEqual([
    { categories: updated(2), leftOut: [] },
    { products: updated(4), leftOut: [] },
    { pages: updated(page.content.pages.length), leftOut: [] },
  ]);
  const second = await save("product", "second.json");
  const renamed = JSON.stringify(product.content).replaceAll("first-pic", "second-pic");
  expect(second.content).toEqual(JSON.parse(renamed));
  const seconds = await readdir(join(folder, "second-pictures"));
  expect(seconds).toEqual(await readdir(join(folder, "first-pictures")));
  expect((await save("category", "again.json")).content).toEqual(category.content);
  expect((await store.features.media.list({ limit: 10, offset: 0 })).count).toBe(2);
  await expect(save("product", "first.json")).rejects.toThrow("EEXIST");

  // Another store gets the same pages, with its own pictures.
  const other = await TestStore.open({ catalog: null });
  try {
    await importStoreFiles(other.core, [page]);
    const [shown] = (await other.shopper.get("/store/pages")).data.pages;
    expect(shown).toMatchObject({ tags: ["story"], hero: { alt: { en: "A red mug" } } });
    const path = `/store/pages/${shown.id}/content?locale=en`;
    const { content, media } = (await other.shopper.get(path)).data;
    expect(Object.keys(media)).toEqual([/media:(\w+)/.exec(content)![1]]);
  } finally {
    await other.close();
  }
});

it("takes a product without the categories that the store lacks, and says so", async () => {
  const [mug] = CATALOG.products;
  const cups = CATALOG.categories[1]!;
  const orphan = await load("category", { categories: [{ ...cups, parent: "gone" }] });
  expect(orphan.leftOut).toEqual([`The category "cups" comes without its parent "gone"`]);
  const attributes = CATALOG.attributes as StoreFileInputOf<"product">["attributes"];
  const named = { ...mug!, categories: ["cups", "tableware", "lost"] };
  const products = [named, { ...named, handle: "two", variants: [OWN] }];
  const report = await load("product", {
    ...{ attributes, products: products as StoreFileInputOf<"product">["products"] },
  });
  expect(report.done.products).toEqual({ created: 2, updated: 0 });
  expect(report.leftOut).toEqual([
    'The store has no category "tableware": products that come without it: 2',
    'The store has no category "lost": products that come without it: 2',
  ]);
  const { content } = await save("product");
  expect(content.products.map(({ categories }) => categories)).toEqual([["cups"], ["cups"]]);
  const loop = ["a", "b"].map((handle, index) => ({
    ...{ handle, name: handle, parent: ["b", "a"][index]! },
  }));
  await expect(load("category", { categories: loop })).rejects.toThrow("each other's parents");
  const unsafe = { handle: "unsafe", title: "Unsafe", variants: [{ ...OWN, sku: "NEW" }] };
  await expect(load("product", { products: [unsafe] })).rejects.toThrow(
    /The product "unsafe".*safety/i,
  );
});

it("refuses a file of another type, before anything changes", async () => {
  const file = async (name: string, content: unknown) => {
    await writeFile(join(folder, name), JSON.stringify(content));
    return join(folder, name);
  };
  const people = await file("people.json", { type: "account", customers: [PERSON] });
  const wrong = await file("wrong.json", { type: "page", pages: [] });
  const none = await file("none.json", { customers: [PERSON] });
  const mistakes = await file("mistakes.json", { type: "product", products: [{ title: 3 }] });
  const loading = (path: string, type: StoreFileType) =>
    importStoreFiles(store.core, [
      { path: people, type: "account" },
      { path, type },
    ]);
  await expect(loading(wrong, "product")).rejects.toThrow('holds the type "page", not "product"');
  await expect(loading(none, "account")).rejects.toThrow('with the key "type": "category"');
  await expect(loading(mistakes, "product")).rejects.toThrow(/products\.0\.title: /);
  expect(await customers()).toEqual([]);
});

it("moves the people of a store, with their role and their password", async () => {
  const { operators } = store.features;
  const password = "a password of a test";
  await operators.createOwner({ email: "Owner@Example.com", password });
  const { id } = (await operators.list())[0]!;
  await operators.change(id, { name: "Olga Martin", phone: "+33611223344" }, id);
  await operators.invite({ email: "invited@example.com", role: "SUPPORT", phone: null }, id);
  await load("account", { customers: [PERSON] });

  const { path, content, report } = await save("account");
  expect(report).toEqual({
    ...{ type: "account", written: { customers: 1, operators: 1 } },
    leftOut: [expect.stringContaining("invited@example.com (they have no password yet)")],
  });
  expect(content.customers).toEqual([PERSON]);
  const owner = content.operators[0]!;
  expect(owner).toMatchObject({ email: "owner@example.com", role: "OWNER", name: "Olga Martin" });
  expect(JSON.stringify(content)).not.toContain(password);
  expect((await stat(path)).mode & 0o077).toBe(0);

  // Another store: they sign in there with the password that they have.
  const signIn = async (email: string, typed = password) =>
    (await store.shopper.post("/auth/sign-in/email", { email, password: typed })).status;
  const mover = { ...owner, email: "moved@example.com", role: "MANAGER" as const };
  const added = await load("account", { operators: [mover, { ...owner, role: "SUPPORT" }] });
  expect(added.done.operators).toEqual({ created: 1, updated: 1 });
  expect(added.leftOut).toEqual([
    "The operator owner@example.com keeps the role OWNER, not SUPPORT",
  ]);
  expect(await signIn(mover.email)).toBe(200);
  expect(await signIn(mover.email, "another one")).toBe(401);
  const moved = (await operators.list()).find(({ email }) => email === mover.email);
  expect(moved).toMatchObject({ role: "MANAGER", phone: "+33611223344" });

  // A file never replaces the password of someone who is there, nor finishes an invitation.
  const { email: other } = await store.operator();
  const again = { ...mover, email: other };
  const taken = { ...mover, email: "invited@example.com" };
  const kept = await load("account", { operators: [again, taken] });
  expect(kept.done.operators).toEqual({ created: 0, updated: 1 });
  expect(kept.leftOut).toHaveLength(2);
  expect(await signIn(other)).toBe(401);
  const plain = load("account", { operators: [{ ...mover, passwordHash: password }] });
  await expect(plain).rejects.toThrow("operators.0.passwordHash");
});

it("keeps the pages that the store needs and the languages that the file lacks", async () => {
  const find = async (path: string) =>
    (await store.features.pages.all()).find(({ texts }) =>
      texts.some((text) => text.path === path),
    );
  const terms = (published: boolean) => ({
    ...{ type: "LEGAL" as const, published, role: "terms" as const },
    texts: { en: { ...EMPTY, path: "terms", title: "New terms", content: "New" } },
  });
  expect((await load("page", { pages: [terms(true)] })).done.pages).toEqual({
    ...{ created: 0, updated: 1 },
  });
  const saved = (await find("terms"))!;
  expect(saved).toMatchObject({ status: "PUBLISHED", role: "terms", updated_by: "import" });
  expect(saved.texts.map(({ locale }) => locale).sort()).toEqual(["en", "fr"]);
  const { leftOut, done } = await load("page", { pages: [terms(false)] });
  expect(done.pages).toEqual({ created: 0, updated: 0 });
  expect(leftOut).toEqual([expect.stringContaining('The draft "New terms"')]);
  expect((await find("terms"))!.status).toBe("PUBLISHED");

  // Nothing of a file is written when it names a language that the store lacks.
  const german = { ...ABOUT, hero: null, texts: { de: ABOUT.texts.fr } };
  await expect(load("page", { pages: [ABOUT, german] })).rejects.toThrow("not have: de");
  expect(await find("our-story")).toBeUndefined();
  const lost = { ...ABOUT, hero: "unknown" };
  await expect(load("page", { pages: [lost] })).rejects.toThrow('The page "Our story"');
  const picture = { id: "lost", file: "lost.png" };
  await expect(load("page", { pictures: [picture] })).rejects.toThrow(
    "lost.png is not next to the file",
  );
});

it("imports many customers together, new and known", async () => {
  await load("account", { customers: [PERSON] });
  const person = (n: number) => ({ email: `person-${n}@example.com`, firstName: `P${n}` });
  const many = [person(1), { ...PERSON, lastName: "Durand" }, person(2), person(3)];
  const report = await load("account", { customers: many });
  expect(report.done.customers).toEqual({ created: 3, updated: 1 });
  expect((await customers()).map(({ email, last_name }) => [email, last_name])).toEqual([
    [ADA, "Durand"],
    ...[1, 2, 3].map((n) => [`person-${n}@example.com`, null]),
  ]);
});

it("never changes what a customer chose, nor brings back whom the store erased", async () => {
  await load("account", { customers: [PERSON] });
  const shopper = await store.signIn(ADA);
  await store.db.updateTable("customer").set({ marketing_opt_in: false }).execute();
  const other = { ...HOME, address1: "4 Example Street" };
  const changed = { ...PERSON, lastName: "Durand", addresses: [HOME, other] };
  const report = await load("account", { customers: [changed] });
  expect(report.done.customers).toEqual({ created: 0, updated: 1 });
  expect(await customers()).toMatchObject([{ last_name: "Durand", marketing_opt_in: false }]);
  const { content } = await save("account");
  expect(content.customers[0]).not.toHaveProperty("marketing");

  // The account of the customer has what was imported.
  const { account } = (await shopper.get("/store/account")).data;
  expect(account).toMatchObject({ first_name: "Ada", last_name: "Durand" });
  const shown = account.addresses as { address_1: string; is_default_shipping: boolean }[];
  expect(shown.map((row) => [row.address_1, row.is_default_shipping]).sort()).toEqual([
    ["3 Example Street", true],
    ["4 Example Street", false],
  ]);

  await store.command({ action: "remove", accounts: [ADA], isErased: true });
  const after = await load("account", { customers: [PERSON] });
  expect(after.done.customers).toEqual({ created: 0, updated: 0 });
  expect(after.leftOut).toEqual([expect.stringContaining("1 customers asked")]);
  expect((await save("account", "erased.json")).content.customers).toEqual([]);
});
