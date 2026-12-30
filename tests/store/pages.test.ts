import sharp from "sharp";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { expectOk, type Operator, SETUP, TestStore, THEMES } from "../support/index.js";

let store: TestStore;
let manager: Operator;
let productId: string;
beforeEach(async () => {
  store = await TestStore.open({
    themes: THEMES,
    answers: { setup: { ...SETUP, theme: "linen" } },
  });
  manager = await store.operator("MANAGER");
  productId = await idOf("sample-mug");
});
afterEach(() => store?.close());

const idOf = async (handle: string) =>
  (await store.shopper.get(`/store/products/by-handle/${handle}`)).data.id as string;
const get = async (path: string) => expectOk(await manager.get(`/admin/${path}`)).data;
const post = (path: string, body: object) => manager.post(`/admin/${path}`, body);
const shop = async (path: string) => (await store.shopper.get(`/store/${path}`)).data;
const text = (title: string, over: object = {}) => ({
  ...{ title, content: `About ${title}` },
  ...over,
});
const page = (over: object = {}) => ({
  ...{ type: "ARTICLE", status: "PUBLISHED", tags: ["care"] },
  texts: { en: text("Care for a mug") },
  ...over,
});
const addPicture = async (name = "mug.png") => {
  const file = await sharp({
    create: { width: 3000, height: 1500, channels: 3, background: "#336655" },
  })
    .withExif({ IFD0: { Copyright: "SECRET-PLACE" } })
    .png()
    .toBuffer();
  return post("media", { name, content: file.toString("base64") });
};
/** The id that an address leads to and the language it is in, or null. */
const at = async (address: string, locale = "en") => {
  const { found } = await shop(`addresses/${address}?locale=${locale}`);
  return found && `${found.id} ${found.locale}`;
};

describe("addresses", () => {
  const PATHS = { en: "sample-mug", "en-BE": "sample-mug", fr: "tasse-d-exemple" };
  const pathsOf = async (id = productId) => (await shop(`products/${id}`)).paths;
  const saveTexts = (texts: object, id = productId) => post(`products/${id}`, { texts });

  it("belong to each language, and are made from the name", async () => {
    expect(await pathsOf()).toEqual(PATHS);
    expect(await at("products/tasse-d-exemple", "fr")).toBe(`${productId} fr`);
    expect(await at("products/sample-mug", "en-BE")).toBe(`${productId} en-BE`);
    expect(await at("products/tasse-d-exemple", "en")).toBe(`${productId} fr`);
    expect(await at("categories/tasse-d-exemple")).toBeNull();
    expect(await at("products/..%2F..%2Fadmin")).toBeNull();
    expect((await store.shopper.get("/store/addresses/orders/tasse")).status).toBe(404);
  });

  it("lead to the new one once they are changed, and to nothing else", async () => {
    const save = (path: string) => saveTexts({ en: { path }, fr: { path: "tasse" } });
    expect((await save("cup")).status).toBe(204);
    expect((await save("goblet")).status).toBe(204);
    for (const old of ["sample-mug", "cup", "goblet"]) {
      expect(await at(`products/${old}`)).toBe(`${productId} en`);
    }
    expect(await at("products/tasse-d-exemple", "fr")).toBe(`${productId} fr`);
    expect(await pathsOf()).toEqual({ en: "goblet", "en-BE": "goblet", fr: "tasse" });
    // Another product takes an old address: it is its own from now on.
    const bowl = await idOf("sample-bowl");
    expect((await saveTexts({ en: { path: "cup" } }, bowl)).status).toBe(204);
    expect(await at("products/cup")).toBe(`${bowl} en`);
    // An empty address is made from the name again.
    await saveTexts({ en: { path: "" }, fr: { path: "" } });
    expect(await pathsOf()).toEqual(PATHS);
  });

  it("are refused when they are taken or are no address", async () => {
    const taken = await saveTexts({ en: { path: "sample-bowl" } });
    expect(taken.status).toBe(409);
    expect(taken.data.message).toContain("sample-bowl");
    for (const path of ["../x", "A b", "x/y", "-"]) {
      expect([path, (await saveTexts({ en: { path } })).status]).toEqual([path, 400]);
    }
    expect(await pathsOf()).toEqual(PATHS);
  });

  it("keep a draft to themselves, and forget what is deleted", async () => {
    await post(`products/${productId}`, { status: "DRAFT" });
    expect(await at("products/sample-mug")).toBeNull();
    await post(`products/${productId}`, { status: "PUBLISHED" });
    expect(await at("products/sample-mug")).toBe(`${productId} en`);
    await store.command({ action: "remove", products: ["sample-set", "sample-mug"] });
    expect(await at("products/sample-mug")).toBeNull();
  });

  it("are given to a language that is prepared", async () => {
    await saveTexts({ fr: { title: "Grande tasse" } });
    const owner = await store.operator();
    const { setup } = (await owner.get("/admin/setup")).data;
    const { theme: _theme, id: _id, ...known } = setup;
    expectOk(await owner.post("/admin/setup", { ...known, preparing: ["de"] }));
    expect((await saveTexts({ de: { title: "Große Tasse" } })).status).toBe(204);
    expect((await get(`products/${productId}`)).product.texts.de.path).toBe("grosse-tasse");
    // Nobody sees it before the language is open.
    expect(await at("products/grosse-tasse", "de")).toBeNull();
  });
});

describe("texts for search engines", () => {
  it("are given in the language of the page, and in its base language", async () => {
    const texts = { en: { seo_title: "Mugs that last" }, fr: { seo_title: "Mugs" } };
    expect((await post(`products/${productId}`, { texts })).status).toBe(204);
    const seo = async (locale: string) =>
      (await shop(`products/${productId}?locale=${locale}`)).seo;
    expect(await seo("en")).toEqual({ title: "Mugs that last", description: null });
    expect(await seo("en-BE")).toEqual({ title: "Mugs that last", description: null });
    expect(await seo("fr")).toEqual({ title: "Mugs", description: null });
    await post(`products/${productId}`, { texts: { en: { seo_title: "" } } });
    expect(await seo("en")).toBeNull();
    const [category] = (await get("categories")).categories;
    const own = { en: { seo_title: "Shelf", seo_description: "All of it" } };
    expect((await post(`categories/${category.id}`, { texts: own })).status).toBe(204);
    const { categories } = await shop("categories?locale=en");
    const shown = categories.find((one: { id: string }) => one.id === category.id);
    expect(shown.seo).toEqual({ title: "Shelf", description: "All of it" });
  });

  it("refuse an unknown language", async () => {
    expect((await post(`products/${productId}`, { texts: { xx: {} } })).status).toBe(400);
  });
});

describe("the media library", () => {
  it("keeps a clean picture, its texts, and its file while a page shows it", async () => {
    const added = await addPicture();
    expect(added.status).toBe(201);
    const { id, url, width, height } = added.data.media;
    expect([width, height]).toEqual([2560, 1280]);
    const { file_key } = await store.db
      .selectFrom("media_file")
      .select("file_key")
      .where("id", "=", id)
      .executeTakeFirstOrThrow();
    const { files } = store.core.platform;
    const kept = await files.read(file_key!);
    expect(kept.includes("SECRET-PLACE")).toBe(false);
    expect((await sharp(kept).metadata()).format).toBe("webp");

    expectOk(await post(`media/${id}`, { alt: { en: "A mug", fr: "" } }));
    const saved = await post("pages", page({ hero_media_id: id }));
    expect(saved.status).toBe(201);
    expect(await get("media?q=mug")).toMatchObject({
      count: 1,
      media: [{ id, alt: { en: "A mug" }, used_by: [{ title: "Care for a mug" }] }],
    });
    const [shown] = (await shop("pages")).pages;
    expect(shown.hero).toEqual({ url, width, height, alt: { en: "A mug" } });

    const remove = () => manager.delete(`/admin/media/${id}`);
    const refused = await remove();
    expect(refused.status).toBe(400);
    expect(refused.data.message).toContain("Care for a mug");
    await manager.delete(`/admin/pages/${saved.data.page.id}`);
    expect((await remove()).status).toBe(204);
    await store.work();
    await expect(files.read(file_key!)).rejects.toThrow();
  });

  it("refuses what is not a photo", async () => {
    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script/></svg>');
    for (const content of [svg.toString("base64"), "", "not base64!"]) {
      expect((await post("media", { name: "x.svg", content })).status).toBe(400);
    }
  });
});

describe("the pages of a new store", () => {
  const list = () => get("pages?limit=100");

  it("are drafts to complete, which are missing until they are published", async () => {
    const { pages, missing } = await list();
    expect(pages).toHaveLength(8);
    expect(pages.every(({ status }: { status: string }) => status === "DRAFT")).toBe(true);
    expect((await shop("pages")).pages).toEqual([]);
    expect(missing).toHaveLength(7);
    const terms = missing.find(({ role }: { role: string }) => role === "terms");
    expect(terms.locales).toEqual(["en", "fr", "en-BE"]);

    const { page: draft } = await get(`pages/${terms.page_id}`);
    const locales = draft.texts.map(({ locale }: { locale: string }) => locale);
    expect(locales.sort()).toEqual(["en", "fr"]);
    const english = draft.texts.find(({ locale }: { locale: string }) => locale === "en");
    const { title, path, content } = english;
    const body = { type: "LEGAL", status: "PUBLISHED", role: "terms" };
    const texts = { en: { title, path, content } };
    const saved = await post(`pages/${draft.id}`, { ...body, texts, updated_at: draft.updated_at });
    expect(saved.status).toBe(200);
    const left = (await list()).missing.find(({ role }: { role: string }) => role === "terms");
    expect(left).toEqual({ role: "terms", locales: ["fr"], page_id: draft.id });
  });

  it("are written once, and only for the uses that no page has", async () => {
    const { missing } = await list();
    const { page_id: id } = missing.find(({ role }: { role: string }) => role === "shipping");
    expect((await manager.delete(`/admin/pages/${id}`)).status).toBe(204);
    // An address that is taken is left to the page that has it.
    const { page_id: returns } = missing.find(({ role }: { role: string }) => role === "returns");
    await manager.delete(`/admin/pages/${returns}`);
    const texts = { en: text("Back", { path: "returns-and-refunds" }) };
    expectOk(await post("pages", page({ type: "PAGE", texts })));
    await store.deployAgain();
    const { pages } = await list();
    expect(pages).toHaveLength(8);
    const roles = pages.map(({ role }: { role: string }) => role);
    expect(roles).toContain("shipping");
    expect(roles).not.toContain("returns");
  });
});

describe("the texts of the shop", () => {
  const shown = (locale: string) => shop(`shop?locale=${locale}`);

  it("replace those of the theme, in one language, until they are emptied", async () => {
    const { texts } = (await get("shop")).shop;
    expect(texts.find(({ name }: { name: string }) => name === "home.lead")).toEqual({
      ...{ name: "home.lead", values: ["days"], own: {} },
      defaults: {
        ...{ en: "Back in {days} days", "en-BE": "Back in {days} days" },
        fr: "Retour en {days} jours",
      },
    });
    const own = { en: { "home.lead": "{days} days", "home.title": "" } };
    expect((await post("shop", { texts: own })).status).toBe(200);
    expect(await shown("en-BE")).toEqual({ texts: { "home.lead": "{days} days" }, pictures: {} });
    expect(await shown("fr")).toEqual({ texts: {}, pictures: {} });
    await post("shop", { texts: { en: { "home.lead": null } } });
    expect((await shown("en")).texts).toEqual({});
  });

  it("come with pictures of the library, which are kept while they are shown", async () => {
    const { id } = (await addPicture()).data.media;
    await post("shop", { pictures: { "home.hero": id } });
    expect((await shown("en")).pictures["home.hero"]).toMatchObject({ width: 2560 });
    expect((await get("shop")).shop.media[id]).toBeDefined();
    const refused = await manager.delete(`/admin/media/${id}`);
    expect(refused.data.message).toContain("home.hero");
    await post("shop", { pictures: { "home.hero": null } });
    expect((await shown("en")).pictures).toEqual({});
  });

  it("are refused when the theme does not have them", async () => {
    const cases: [object, string][] = [
      [{ texts: { en: { "home.none": "A" } } }, "home.none"],
      [{ texts: { en: { "home.title": "In {days}" } } }, "{days}"],
      [{ texts: { xx: {} } }, "xx"],
      [{ pictures: { "home.none": null } }, "home.none"],
      [{ pictures: { "home.hero": "media_none" } }, "media_none"],
    ];
    for (const [body, message] of cases) {
      const answer = await post("shop", body);
      expect([body, answer.status]).toEqual([body, 400]);
      expect(answer.data.message).toContain(message);
    }
  });
});

describe("the page editor", () => {
  const add = async (over: object = {}) => expectOk(await post("pages", page(over))).data.page;
  const shownIds = async () =>
    (await shop("pages")).pages.map(({ id }: { id: string }) => id) as string[];

  it("shows an article by its type, with an address made from its title", async () => {
    const english = { description: "In short", seo_title: "Mug care" };
    const texts = { en: text("Care for a mug", english), fr: text("Entretenir une tasse") };
    const { id } = await add({ texts });
    const { pages } = await shop("pages");
    expect(pages).toMatchObject([{ type: "ARTICLE", tags: ["care"], role: null, hero: null }]);
    const rows = pages[0].texts as { locale: string; path: string; seo: object }[];
    expect(Object.fromEntries(rows.map(({ locale, path }) => [locale, path]))).toEqual({
      ...{ en: "care-for-a-mug", fr: "entretenir-une-tasse" },
    });
    expect(rows.find(({ locale }) => locale === "en")!.seo).toEqual({
      ...{ title: "Mug care", description: null },
    });
    expect(await shop(`pages/${id}/content?locale=fr`)).toEqual({
      ...{ content: "About Entretenir une tasse", media: {} },
    });
  });

  it("is turned on and off from the list, except when the store needs it", async () => {
    const { id } = await add({ status: "DRAFT" });
    expect(await shownIds()).toEqual([]);
    expect((await store.shopper.get(`/store/pages/${id}/content?locale=en`)).status).toBe(404);
    const turn = async (status: string, of = id) => post(`pages/${of}/status`, { status });
    expect((await turn("PUBLISHED")).status).toBe(204);
    expect(await shownIds()).toEqual([id]);
    // Nothing else changed, and a second time does nothing.
    expect((await turn("PUBLISHED")).status).toBe(204);
    expect((await get(`pages/${id}`)).page).toMatchObject({
      ...{ tags: ["care"], texts: [{ version: 1 }] },
    });
    expect((await turn("DRAFT")).status).toBe(204);
    expect(await shownIds()).toEqual([]);

    expect((await turn("GONE")).status).toBe(400);
    expect((await turn("DRAFT", "page_none")).status).toBe(404);
    const terms = { type: "LEGAL", role: "terms", texts: { en: text("Our terms") } };
    const { id: needed } = await add(terms);
    const refused = await turn("DRAFT", needed);
    expect(refused.status).toBe(400);
    expect(refused.data.message).toContain("The store needs this page");
    expect(await shownIds()).toEqual([needed]);
  });

  it("leads the old address of a page to the new one, in its language", async () => {
    const { id, updated_at } = await add({ type: "PAGE" });
    const texts = { en: text("Care for a mug", { path: "mug-care" }) };
    expectOk(await post(`pages/${id}`, page({ type: "PAGE", texts, updated_at })));
    expect(await at("pages/care-for-a-mug")).toBe(`${id} en`);
    expect(await at("pages/mug-care")).toBe(`${id} en`);
    // Someone who opened the page before that change does not undo it.
    const late = await post(`pages/${id}`, page({ type: "PAGE", updated_at }));
    expect(late.status).toBe(409);
  });

  it("gives each role to one published page, and counts its versions", async () => {
    const terms = (title: string, over = {}) => ({
      ...{ type: "LEGAL", role: "terms", texts: { en: text(title) }, ...over },
    });
    const first = await add(terms("Our terms"));
    const second = await add(terms("New terms"));
    const roles = async () =>
      Object.fromEntries(
        (await shop("pages")).pages.map((row: { id: string; role: string }) => [row.id, row.role]),
      );
    expect(await roles()).toEqual({ [first.id]: null, [second.id]: "terms" });
    const save = (over: object) => post(`pages/${second.id}`, page(terms("New terms", over)));
    expect((await post("pages", page(terms("Draft", { status: "DRAFT" })))).status).toBe(400);
    // The store always keeps a page for each use: it is replaced, never removed.
    const { updated_at } = second;
    for (const over of [{ role: null }, { status: "DRAFT" }]) {
      expect((await save({ ...over, updated_at })).data.message).toContain("needs this page");
    }
    expect((await manager.delete(`/admin/pages/${second.id}`)).status).toBe(400);
    expect(await roles()).toEqual({ [first.id]: null, [second.id]: "terms" });

    const version = async () =>
      (await shop("pages")).pages.find((row: { id: string }) => row.id === second.id).texts[0]
        .version;
    expect(await version()).toMatch(/^\d{4}-\d\d-\d\d\.1$/);
    const same = expectOk(await save({ updated_at, tags: ["law"] })).data.page;
    expect(await version()).toMatch(/\.1$/);
    const texts = { en: text("Newer terms") };
    expectOk(await save({ texts, updated_at: same.updated_at }));
    expect(await version()).toMatch(/\.2$/);
  });

  it("refuses a page that could not be shown", async () => {
    const secret = text("A", { content: "{{security.adminPasswordLength}}" });
    const cases: [object, string][] = [
      [{ type: "PAGE", texts: { en: text("Cart") } }, "cart"],
      [{ type: "PAGE", texts: { en: text("De") } }, "de"],
      [{ type: "PAGE", texts: { en: text("Produits") } }, "produits"],
      [{ texts: { en: text("A", { path: "../x" }) } }, "../x"],
      [{ texts: { en: text("茶碗") } }, "address"],
      [{ texts: { xx: text("A") } }, "xx"],
      [{ texts: {} }, "one language"],
      [{ hero_media_id: "media_none" }, "media_none"],
      [{ texts: { en: secret } }, "security.adminPasswordLength"],
    ];
    for (const [over, message] of cases) {
      const answer = await post("pages", page(over));
      expect([over, answer.status]).toEqual([over, 400]);
      expect(answer.data.message).toContain(message);
    }
    await add();
    const taken = await post("pages", page());
    expect(taken.status).toBe(409);
    expect(taken.data.message).toContain("care-for-a-mug");
  });

  it("is closed to support", async () => {
    const support = await store.operator("SUPPORT");
    for (const area of ["pages", "media", "shop"]) {
      expect([area, (await support.get(`/admin/${area}`)).status]).toEqual([area, 403]);
    }
  });
});
