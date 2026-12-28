import { medusaIntegrationTestRunner } from "@medusajs/test-utils";
import { Modules } from "@medusajs/framework/utils";
import sharp from "sharp";
import catalog from "../app/catalog.json";
import {
  adminHeaders,
  APP,
  eventually,
  getRuntime,
  seedStore,
  setupStore,
  TEST_ENV,
} from "./helpers";

medusaIntegrationTestRunner({
  cwd: APP,
  medusaConfigFile: APP,
  env: TEST_ENV,
  testSuite: ({ api, getContainer }) => {
    let key: object;
    let manager: { userId: string; config: object };
    let productId: string;
    beforeEach(async () => {
      const { publishableKey } = await seedStore(getContainer(), catalog);
      key = { headers: { "x-publishable-api-key": publishableKey }, validateStatus: () => true };
      manager = await adminHeaders(getContainer(), true, "MANAGER");
      const products = getContainer().resolve(Modules.PRODUCT);
      [{ id: productId }] = (await products.listProducts({ handle: "sample-mug" })) as [
        { id: string },
      ];
    });

    const admin = (path: string, body?: object) =>
      body
        ? api.post(`/admin/${path}`, body, manager.config)
        : api.get(`/admin/${path}`, manager.config);
    const store = (path: string) => api.get(`/store/moduler/${path}`, key);
    const text = (title: string, over: object = {}) => ({
      title,
      content: `About ${title}`,
      ...over,
    });
    const page = (over: object = {}) => ({
      type: "ARTICLE",
      status: "PUBLISHED",
      tags: ["care"],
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
      return admin("moduler/media", { name, content: file.toString("base64") });
    };

    /** @returns The id that an address leads to and the language it is in, or null. */
    const at = async (address: string, locale = "en") => {
      const { found } = (await store(`addresses/${address}?locale=${locale}`)).data;
      return found && `${found.id} ${found.locale}`;
    };
    const pathsOf = async (id: string) => (await store(`products/${id}`)).data.paths;
    const productSeo = (id = productId) => `moduler/seo/products/${id}`;
    const inLanguage = (locale: string, title: string) =>
      admin("translations/batch", {
        create: [
          {
            reference: "product",
            reference_id: productId,
            locale_code: locale,
            translations: { title },
          },
        ],
      });

    describe("addresses", () => {
      it("belong to each language, and are made from the name", async () => {
        expect(await pathsOf(productId)).toEqual({ en: "sample-mug", fr: "tasse-d-exemple" });
        expect(await at("products/tasse-d-exemple", "fr")).toBe(`${productId} fr`);
        expect(await at("products/tasse-d-exemple", "fr-BE")).toBe(`${productId} fr-BE`);
        expect(await at("products/tasse-d-exemple", "en")).toBe(`${productId} fr`);
        expect(await at("categories/tasse-d-exemple")).toBeNull();
        expect(await at("products/..%2F..%2Fadmin")).toBeNull();
        expect((await store("addresses/orders/tasse")).status).toBe(404);
        const { paths } = (await store(`products/paths?ids=${productId},prod_none`)).data;
        expect(paths).toEqual({ [productId]: { en: "sample-mug", fr: "tasse-d-exemple" } });
      });

      it("lead to the new one once they are changed, and to nothing else", async () => {
        const save = (path: string) =>
          admin(productSeo(), { texts: { en: { path }, fr: { path: "tasse" } } });
        expect((await save("cup")).status).toBe(204);
        expect((await save("goblet")).status).toBe(204);
        for (const old of ["sample-mug", "cup", "goblet"]) {
          expect(await at(`products/${old}`)).toBe(`${productId} en`);
        }
        expect(await at("products/tasse-d-exemple", "fr")).toBe(`${productId} fr`);
        expect(await pathsOf(productId)).toEqual({ en: "goblet", fr: "tasse" });
        // Another product takes an old address: it is its own from now on.
        const [bowl] = (await getContainer()
          .resolve(Modules.PRODUCT)
          .listProducts({ handle: "sample-bowl" })) as [{ id: string }];
        await admin(productSeo(bowl.id), { texts: { en: { path: "cup" } } });
        expect(await at("products/cup")).toBe(`${bowl.id} en`);
        // An empty address is made from the name again.
        await admin(productSeo(), { texts: { en: {}, fr: {} } });
        expect(await pathsOf(productId)).toEqual({ en: "sample-mug", fr: "tasse-d-exemple" });
      });

      it("are refused when they are taken or are no address", async () => {
        const save = (path: string, locale = "en") =>
          admin(productSeo(), { texts: { [locale]: { path } } });
        const taken = await save("sample-bowl");
        expect(taken.status).toBe(422);
        expect(taken.data.message).toContain("sample-bowl");
        for (const path of ["../x", "A b", "x/y", "-"]) {
          expect((await save(path)).status).toBe(400);
        }
        expect(await pathsOf(productId)).toEqual({ en: "sample-mug", fr: "tasse-d-exemple" });
      });

      it("keep a draft to themselves, and wait for its name", async () => {
        await admin(`products/${productId}`, { status: "draft" });
        expect(await at("products/sample-mug")).toBeNull();
        // As one that has never been published.
        const { catalogTexts, addresses } = await getRuntime(getContainer());
        await catalogTexts.forget("PRODUCT", [productId]);
        await addresses.complete("PRODUCT");
        expect(await catalogTexts.read("PRODUCT", [productId])).toEqual({});
        await admin(`products/${productId}`, { status: "published", handle: "blue-cup" });
        await eventually(async () => (await at("products/blue-cup")) !== null);
      });

      it("are given to a language that is prepared, and forgotten with what is deleted", async () => {
        await inLanguage("de", "Große Tasse");
        const owner = await adminHeaders(getContainer());
        const { data } = await api.get("/admin/moduler/setup", owner.config);
        const prepared = await api.post(
          "/admin/moduler/setup",
          { ...data.setup, preparing: ["de"] },
          owner.config,
        );
        expect(prepared.status).toBe(204);
        await eventually(async () => (await at("products/grosse-tasse", "de")) !== null);
        await api.delete(`/admin/products/${productId}`, owner.config);
        await eventually(async () => {
          const { redirectStore, catalogTexts } = await getRuntime(getContainer());
          const old = await redirectStore.find("PRODUCT", "sample-mug");
          return (
            old.length === 0 && (await catalogTexts.find("PRODUCT", "sample-mug")).length === 0
          );
        });
      });
    });

    describe("texts for search engines", () => {
      const own = (title: string | null, description: string | null = null) => ({
        title,
        description,
      });

      it("give them in the language of the page, and in its base language", async () => {
        const texts = { en: { title: "Mugs that last", description: "" }, fr: { title: "Mugs" } };
        expect((await admin(productSeo(), { texts })).status).toBe(204);
        expect((await admin(productSeo())).data).toMatchObject({
          default_locale: "en",
          texts: {
            en: { path: "sample-mug", ...own("Mugs that last") },
            fr: { path: "tasse-d-exemple", ...own("Mugs") },
          },
        });
        const seo = async (locale: string) =>
          (await store(`products/${productId}?locale=${locale}`)).data.seo;
        expect(await seo("en")).toEqual(own("Mugs that last"));
        expect(await seo("fr-BE")).toEqual(own("Mugs"));
        await admin(productSeo(), { texts: { en: {} } });
        expect(await seo("en")).toBeNull();
      });

      it("refuse an unknown language or product, and give those of the categories", async () => {
        const texts = { en: { title: "Shelf", description: "All of it" } };
        expect((await admin(productSeo("prod_none"), { texts })).status).toBe(404);
        expect((await admin(`moduler/seo/orders/${productId}`, { texts })).status).toBe(404);
        expect((await admin(productSeo(), { texts: { xx: {} } })).status).toBe(400);
        const { data } = await admin("product-categories");
        const [{ id }] = data.product_categories;
        await admin(`moduler/seo/categories/${id}`, { texts });
        const { categories } = (await store("categories")).data;
        expect(Object.keys(categories)).toHaveLength(data.product_categories.length);
        expect(categories[id]).toEqual({
          paths: { en: expect.any(String), fr: expect.any(String) },
          seo: { en: own("Shelf", "All of it") },
        });
      });
    });

    describe("the media library", () => {
      it("keeps a clean picture, its texts, and its file while a page shows it", async () => {
        const added = await addPicture();
        expect(added.status).toBe(201);
        const { id, url, width, height } = added.data.media;
        expect([width, height]).toEqual([2560, 1280]);
        const files = getContainer().resolve(Modules.FILE);
        const { file_key } = await (
          await getRuntime(getContainer())
        ).mediaStore.retrieveMediaFile(id);
        const kept = await files.getAsBuffer(file_key);
        expect(kept.includes("SECRET-PLACE")).toBe(false);
        expect((await sharp(kept).metadata()).format).toBe("webp");

        expect((await admin(`moduler/media/${id}`, { alt: { en: "A mug", fr: "" } })).status).toBe(
          204,
        );
        const saved = await admin("moduler/pages", page({ hero_media_id: id }));
        expect(saved.status).toBe(201);
        const { data } = await admin("moduler/media?text=mug");
        expect(data).toMatchObject({
          count: 1,
          media: [{ id, alt: { en: "A mug" }, uses: [{ title: "Care for a mug" }] }],
        });
        expect((await store("pages")).data.pages[0].hero).toEqual({
          url,
          width,
          height,
          alt: { en: "A mug" },
        });

        const remove = () => api.delete(`/admin/moduler/media/${id}`, manager.config);
        const refused = await remove();
        expect(refused.status).toBe(400);
        expect(refused.data.message).toContain("Care for a mug");
        await api.delete(`/admin/moduler/pages/${saved.data.page.id}`, manager.config);
        expect((await remove()).status).toBe(204);
        await expect(files.getAsBuffer(file_key)).rejects.toThrow();
      });

      it("refuses what is not a photo", async () => {
        const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script/></svg>');
        for (const content of [svg.toString("base64"), "", "not base64!"]) {
          const answer = await admin("moduler/media", { name: "x.svg", content });
          expect(answer.status).toBe(400);
        }
      });
    });

    describe("the pages of a new store", () => {
      const list = async () => (await admin("moduler/pages?limit=100")).data;

      it("are drafts to complete, which are missing until they are published", async () => {
        const { pages, missing } = await list();
        expect(pages).toHaveLength(8);
        expect(pages.every(({ status }: any) => status === "DRAFT")).toBe(true);
        expect((await store("pages")).data.pages).toEqual([]);
        expect(missing).toHaveLength(7);
        const terms = missing.find(({ role }: any) => role === "terms");
        expect(terms.locales).toEqual(["en", "fr"]);

        const { page: draft } = (await admin(`moduler/pages/${terms.page_id}`)).data;
        expect(draft.texts.map(({ locale }: any) => locale).sort()).toEqual(["en", "fr"]);
        const english = draft.texts.find(({ locale }: any) => locale === "en");
        const { title, path, content } = english;
        const saved = await admin(`moduler/pages/${draft.id}`, {
          type: "LEGAL",
          status: "PUBLISHED",
          role: "terms",
          texts: { en: { title, path, content } },
          updated_at: draft.updated_at,
        });
        expect(saved.status).toBe(200);
        const left = (await list()).missing.find(({ role }: any) => role === "terms");
        expect(left).toEqual({ role: "terms", locales: ["fr"], page_id: draft.id });
      });

      it("are written once, and only for the uses that no page has", async () => {
        const { missing } = await list();
        const { page_id: id } = missing.find(({ role }: any) => role === "shipping");
        expect((await api.delete(`/admin/moduler/pages/${id}`, manager.config)).status).toBe(204);
        // An address that is taken is left to the page that has it.
        const { page_id: returns } = missing.find(({ role }: any) => role === "returns");
        await api.delete(`/admin/moduler/pages/${returns}`, manager.config);
        await admin(
          "moduler/pages",
          page({ type: "PAGE", texts: { en: text("Back", { path: "returns-and-refunds" }) } }),
        );
        await setupStore(getContainer());
        const { pages } = await list();
        expect(pages).toHaveLength(8);
        const roles = pages.map(({ role }: any) => role);
        expect(roles).toContain("shipping");
        expect(roles).not.toContain("returns");
      });
    });

    describe("the texts of the shop", () => {
      const shop = async (locale: string) => (await store(`shop?locale=${locale}`)).data;

      it("replace those of the theme, in one language, until they are emptied", async () => {
        const { data } = await admin("moduler/shop");
        expect(data.shop.texts.find(({ name }: any) => name === "home.lead")).toEqual({
          name: "home.lead",
          values: ["days"],
          defaults: { en: "Back in {days} days", fr: "Retour en {days} jours" },
          own: {},
        });
        const texts = { fr: { "home.lead": "{days} jours", "home.title": "" } };
        const saved = await admin("moduler/shop", { texts });
        expect(saved.status).toBe(200);
        expect(await shop("fr-BE")).toEqual({
          texts: { "home.lead": "{days} jours" },
          pictures: {},
        });
        expect(await shop("en")).toEqual({ texts: {}, pictures: {} });
        await admin("moduler/shop", { texts: { fr: { "home.lead": null } } });
        expect((await shop("fr")).texts).toEqual({});
      });

      it("come with pictures of the library, which are kept while they are shown", async () => {
        const { id } = (await addPicture()).data.media;
        await admin("moduler/shop", { pictures: { "home.hero": id } });
        expect((await shop("en")).pictures["home.hero"]).toMatchObject({ width: 2560 });
        expect((await admin("moduler/shop")).data.shop.media[id]).toBeDefined();
        const refused = await api.delete(`/admin/moduler/media/${id}`, manager.config);
        expect(refused.data.message).toContain("home.hero");
        await admin("moduler/shop", { pictures: { "home.hero": null } });
        expect((await shop("en")).pictures).toEqual({});
      });

      it.each([
        ["an unknown text", { texts: { en: { "home.none": "A" } } }, "home.none"],
        ["an unknown value", { texts: { en: { "home.title": "In {days}" } } }, "{days}"],
        ["an unknown language", { texts: { xx: {} } }, "xx"],
        ["an unknown place", { pictures: { "home.none": null } }, "home.none"],
        ["an unknown picture", { pictures: { "home.hero": "media_none" } }, "media_none"],
      ])("refuse %s", async (_name, body, message) => {
        const answer = await admin("moduler/shop", body);
        expect(answer.status).toBe(400);
        expect(answer.data.message).toContain(message);
      });
    });

    describe("the page editor", () => {
      it("shows an article by its type, with an address made from its title", async () => {
        const { data } = await admin(
          "moduler/pages",
          page({
            texts: {
              en: text("Care for a mug", { description: "In short", seo_title: "Mug care" }),
              fr: text("Entretenir une tasse"),
            },
          }),
        );
        const { pages } = (await store("pages")).data;
        expect(pages).toMatchObject([
          { type: "ARTICLE", tags: ["care"], role: null, hero: null, texts: expect.any(Array) },
        ]);
        expect(
          Object.fromEntries(pages[0].texts.map((row: any) => [row.locale, row.path])),
        ).toEqual({ en: "care-for-a-mug", fr: "entretenir-une-tasse" });
        const english = pages[0].texts.find((row: any) => row.locale === "en");
        expect(english.seo).toEqual({ title: "Mug care", description: null });
        const content = await store(`pages/${data.page.id}/content?locale=fr`);
        expect(content.data).toEqual({ content: "About Entretenir une tasse", media: {} });
      });

      it("keeps a draft to itself", async () => {
        const { data } = await admin("moduler/pages", page({ status: "DRAFT" }));
        expect((await store("pages")).data.pages).toEqual([]);
        expect((await store(`pages/${data.page.id}/content?locale=en`)).status).toBe(404);
      });

      it("is turned on and off from the list, except when the store needs it", async () => {
        const { data } = await admin("moduler/pages", page({ status: "DRAFT" }));
        const turn = (status: string, id = data.page.id) =>
          admin(`moduler/pages/${id}/status`, { status });
        const shown = async () => (await store("pages")).data.pages.map(({ id }: any) => id);
        expect((await turn("PUBLISHED")).status).toBe(204);
        expect(await shown()).toEqual([data.page.id]);
        // Nothing else changed, and a second time does nothing.
        expect((await turn("PUBLISHED")).status).toBe(204);
        const { page: after } = (await admin(`moduler/pages/${data.page.id}`)).data;
        expect(after).toMatchObject({ tags: ["care"], texts: [{ version: 1 }] });
        expect((await turn("DRAFT")).status).toBe(204);
        expect(await shown()).toEqual([]);

        expect((await turn("GONE")).status).toBe(400);
        expect((await turn("DRAFT", "page_none")).status).toBe(404);
        const terms = page({ type: "LEGAL", role: "terms", texts: { en: text("Our terms") } });
        const needed = (await admin("moduler/pages", terms)).data.page.id;
        const refused = await turn("DRAFT", needed);
        expect(refused.status).toBe(400);
        expect(refused.data.message).toContain("The store needs this page");
        expect(await shown()).toEqual([needed]);
      });

      it("leads the old address of a page to the new one, in its language", async () => {
        const { data } = await admin("moduler/pages", page({ type: "PAGE" }));
        const { id, updated_at } = data.page;
        const texts = { en: text("Care for a mug", { path: "mug-care" }) };
        const saved = await admin(`moduler/pages/${id}`, page({ type: "PAGE", texts, updated_at }));
        expect(saved.status).toBe(200);
        expect(await at("pages/care-for-a-mug")).toBe(`${id} en`);
        expect(await at("pages/mug-care")).toBe(`${id} en`);
        // Someone who opened the page before that change does not undo it.
        const late = await admin(`moduler/pages/${id}`, page({ type: "PAGE", updated_at }));
        expect(late.status).toBe(409);
      });

      it("gives each role to one published page, and counts its versions", async () => {
        const terms = (title: string, over = {}) =>
          page({ type: "LEGAL", role: "terms", texts: { en: text(title) }, ...over });
        const first = (await admin("moduler/pages", terms("Our terms"))).data.page;
        const moved = await admin("moduler/pages", terms("New terms"));
        expect(moved.data).toMatchObject({ page: { role: "terms" } });
        const second = moved.data.page;
        const roles = async () =>
          Object.fromEntries(
            (await store("pages")).data.pages.map((row: any) => [row.id, row.role]),
          );
        expect(await roles()).toEqual({ [first.id]: null, [second.id]: "terms" });
        expect((await admin("moduler/pages", terms("Draft", { status: "DRAFT" }))).status).toBe(
          400,
        );
        // The store always keeps a page for each use: it is replaced, never removed.
        for (const over of [{ role: null }, { status: "DRAFT" }]) {
          const body = terms("New terms", { ...over, updated_at: second.updated_at });
          const answer = await admin(`moduler/pages/${second.id}`, body);
          expect(answer.data.message).toContain("The store needs this page");
        }
        const removed = await api.delete(`/admin/moduler/pages/${second.id}`, manager.config);
        expect(removed.status).toBe(400);
        expect(await roles()).toEqual({ [first.id]: null, [second.id]: "terms" });

        const version = async () =>
          (await store("pages")).data.pages.find((row: any) => row.id === second.id).texts[0]
            .version;
        expect(await version()).toMatch(/^\d{4}-\d\d-\d\d\.1$/);
        const same = await admin(
          `moduler/pages/${second.id}`,
          terms("New terms", { updated_at: second.updated_at, tags: ["law"] }),
        );
        expect(await version()).toMatch(/\.1$/);
        await admin(
          `moduler/pages/${second.id}`,
          terms("Newer terms", { updated_at: same.data.page.updated_at }),
        );
        expect(await version()).toMatch(/\.2$/);
      });

      it.each([
        ["an address of the store", { type: "PAGE", texts: { en: text("Cart") } }, "cart"],
        ["a language as an address", { type: "PAGE", texts: { en: text("De") } }, "de"],
        ["the name of a section", { type: "PAGE", texts: { en: text("Produits") } }, "produits"],
        ["an address that leaves the site", { texts: { en: text("A", { path: "../x" }) } }, "../x"],
        ["a title without plain letters", { texts: { en: text("茶碗") } }, "address"],
        ["an unknown language", { texts: { xx: text("A") } }, "xx"],
        ["no language", { texts: {} }, "one language"],
        ["a picture that does not exist", { hero_media_id: "media_none" }, "media_none"],
        [
          "a setting that is not public",
          { texts: { en: text("A", { content: "{{economics.marginFloorPercent}}" }) } },
          "economics.marginFloorPercent",
        ],
      ])("refuses %s", async (_name, over, message) => {
        const answer = await admin("moduler/pages", page(over));
        expect(answer.status).toBe(400);
        expect(answer.data.message).toContain(message);
      });

      it("refuses an address that another page has", async () => {
        await admin("moduler/pages", page());
        const answer = await admin("moduler/pages", page());
        expect(answer.status).toBe(422);
        expect(answer.data.message).toContain("care-for-a-mug");
      });

      it("is closed to support", async () => {
        const { config } = await adminHeaders(getContainer(), true, "SUPPORT");
        for (const area of ["pages", "media", "shop", `seo/products/${productId}`]) {
          expect((await api.get(`/admin/moduler/${area}`, config)).status).toBe(403);
        }
      });
    });
  },
});
