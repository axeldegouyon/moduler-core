import { mkdtemp, readdir, readFile, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Modules } from "@medusajs/framework/utils";
import { medusaIntegrationTestRunner } from "@medusajs/test-utils";
import type { StoreFile, StoreFileInput } from "@moduler/config";
import sharp from "sharp";
import catalog from "../app/catalog.json";
import {
  APP,
  exportStoreFile,
  getRuntime,
  importStoreFile,
  setupStore,
  Shopper,
  signIn,
  TEST_ENV,
} from "./helpers";

const ADA = "ada@example.com";
const home = {
  firstName: "Ada",
  lastName: "Martin",
  company: "",
  address1: "3 Example Street",
  address2: "",
  postalCode: "75002",
  city: "Paris",
  province: "",
  country: "fr",
  phone: "",
  isDefaultShipping: true,
  isDefaultBilling: false,
};
const ada = {
  email: ADA,
  firstName: "Ada",
  lastName: "Martin",
  company: "Example Ltd",
  phone: "+33600000000",
  locale: "fr",
  marketing: { agreedAt: "2026-01-02T03:04:05.000Z", policyVersion: "3" },
  addresses: [home],
};
const text = { description: "", content: "" };
const about = {
  type: "PAGE" as const,
  published: true,
  role: null,
  tags: ["story"],
  hero: "picture-of-a-mug",
  publishedAt: "2025-05-06T07:08:09.000Z",
  texts: {
    en: { ...text, path: "our-story", title: "Our story", content: "![](media:picture-of-a-mug)" },
    fr: { ...text, path: "notre-histoire", title: "Notre histoire", seoTitle: "Qui sommes-nous" },
  },
};

medusaIntegrationTestRunner({
  cwd: APP,
  medusaConfigFile: APP,
  env: TEST_ENV,
  testSuite: ({ api, getContainer }) => {
    let folder: string;
    let publishableKey: string;
    beforeEach(async () => {
      ({ publishableKey } = await setupStore(getContainer()));
      folder = await mkdtemp(join(tmpdir(), "transfer-"));
      const picture = { create: { width: 8, height: 4, channels: 3 as const, background: "red" } };
      await writeFile(join(folder, "mug.png"), await sharp(picture).png().toBuffer());
    });

    const load = async (content: StoreFileInput) => {
      const file = join(folder, "input.json");
      await writeFile(file, JSON.stringify(content));
      return importStoreFile(getContainer(), file);
    };
    const save = async (name: string) => {
      const report = await exportStoreFile(getContainer(), join(folder, name));
      const content = JSON.parse(await readFile(join(folder, name), "utf8")) as StoreFile;
      return { report, content };
    };
    const customers = () => getContainer().resolve(Modules.CUSTOMER);

    it("gives back everything that it was given", async () => {
      const [mug, ...others] = catalog.products;
      const seo = { en: { title: "A mug to keep" }, fr: { description: "Une tasse" } };
      const words = { fr: { ...catalog.words.fr, Size: "Taille", Large: "Grande" } };
      const file = {
        ...catalog,
        words,
        categories: [
          { ...catalog.categories[0]!, published: false, seo },
          { ...catalog.categories[1]!, description: "To drink" },
        ],
        products: [
          { ...mug!, images: ["mug.png", "https://example.com/mug.webp"], seo },
          ...others,
          {
            handle: "draft",
            title: "Draft",
            published: false,
            variants: [
              { sku: "D-L", title: "Large", options: { Size: "Large" }, prices: { eur: 3 } },
            ],
          },
        ],
        pictures: [
          { id: "picture-of-a-mug", file: "mug.png", name: "A mug", alt: { en: "A red mug" } },
        ],
        pages: [about],
        customers: [ada],
      } as StoreFileInput;
      const report = await load(file);
      expect(report).toEqual({
        products: { created: 4, updated: 0 },
        pages: { created: 1, updated: 0 },
        customers: { created: 1, updated: 0 },
        leftOut: [],
      });

      const first = await save("first.json");
      expect(first.report.leftOut).toEqual([]);
      expect((await stat(join(folder, "first.json"))).mode & 0o077).toBe(0);
      const { content } = first;
      const byHandle = <T extends { handle: string }>(list: T[]) =>
        [...list].sort((a, b) => (a.handle < b.handle ? -1 : 1));
      expect(content.categories).toMatchObject(byHandle(file.categories!));
      const [copied, address] = content.products.find(({ handle }) => handle === mug!.handle)!
        .images as [string, string];
      expect(address).toBe("https://example.com/mug.webp");
      expect(copied).toMatch(/^first-pictures\/mug-[0-9a-f]{12}\.png$/);
      expect(await readFile(join(folder, copied))).toEqual(await readFile(join(folder, "mug.png")));
      expect(content.products).toMatchObject(
        byHandle(file.products!).map((product) => ({
          ...product,
          ...(product.images && { images: [copied, address] }),
          variants: product.variants.map(({ components, ...variant }) => ({
            ...variant,
            ...(components && { components: expect.arrayContaining(components) }),
          })),
        })),
      );
      expect(content.words).toEqual(words);
      expect(content.attributes).toEqual(catalog.attributes);
      expect(content.pages.find(({ texts }) => texts.en?.path === "our-story")).toEqual(about);
      expect(content.pictures).toEqual([
        {
          ...file.pictures![0]!,
          file: expect.stringMatching(/^first-pictures\/picture-[0-9a-f]{12}\.webp$/),
        },
      ]);
      expect(content.customers).toEqual([ada]);

      // The same store again: nothing is there twice, and nothing changes.
      const again = await importStoreFile(getContainer(), join(folder, "first.json"));
      expect(again).toMatchObject({
        products: { created: 0, updated: 4 },
        pages: { created: 0, updated: content.pages.length },
        customers: { created: 0, updated: 1 },
        leftOut: [],
      });
      const second = await save("second.json");
      const renamed = JSON.stringify(content).replaceAll("first-pictures/", "second-pictures/");
      expect(second.content).toEqual(JSON.parse(renamed));
      expect(await readdir(join(folder, "second-pictures"))).toEqual(
        await readdir(join(folder, "first-pictures")),
      );
      await expect(save("first.json")).rejects.toThrow("EEXIST");
    });

    it("takes and gives one kind alone", async () => {
      const everything = { ...catalog, pages: [{ ...about, hero: null }], customers: [ada] };
      const file = join(folder, "everything.json");
      await writeFile(file, JSON.stringify(everything));
      const zero = { created: 0, updated: 0 };
      expect(await importStoreFile(getContainer(), file, "customer")).toMatchObject({
        ...{ products: zero, pages: zero, customers: { created: 1, updated: 0 } },
      });
      expect(await importStoreFile(getContainer(), file, "product")).toMatchObject({
        ...{ products: { created: 3, updated: 0 }, pages: zero, customers: zero },
      });
      const { written } = await exportStoreFile(getContainer(), join(folder, "c.json"), "customer");
      expect(written).toEqual({ products: 0, pages: 0, customers: 1 });
      const pages = await exportStoreFile(getContainer(), join(folder, "pages.json"), "page");
      expect(pages.written).toMatchObject({ products: 0, customers: 0 });
      expect(pages.written.pages).toBeGreaterThan(0);
      await expect(
        importStoreFile(getContainer(), join(folder, "c.json"), "product"),
      ).rejects.toThrow("holds no product");
    });

    it("keeps the pages that the store needs and the languages that the file lacks", async () => {
      const { pageStore } = await getRuntime(getContainer());
      const find = async (path: string) => {
        const [{ page_id }] = (await pageStore.listPageTexts({ path })) as [{ page_id: string }];
        return pageStore.retrievePage(page_id, { relations: ["texts"] });
      };
      const terms = (published: boolean) => ({
        type: "LEGAL" as const,
        published,
        role: "terms" as const,
        texts: { en: { ...text, path: "terms", title: "New terms", content: "New" } },
      });
      expect((await load({ pages: [terms(true)] })).pages).toEqual({ created: 0, updated: 1 });
      const saved = await find("terms");
      expect(saved).toMatchObject({ status: "PUBLISHED", role: "terms", updated_by: "import" });
      expect(saved.texts.map(({ locale }) => locale).sort()).toEqual(["en", "fr"]);
      const { leftOut, pages } = await load({ pages: [terms(false)] });
      expect(pages).toEqual({ created: 0, updated: 0 });
      expect(leftOut).toEqual([expect.stringContaining('The draft "New terms"')]);
      expect((await find("terms")).status).toBe("PUBLISHED");

      // Nothing of a file is written when it names a language that the store lacks.
      const german = { ...about, hero: null, texts: { de: about.texts.fr } };
      await expect(load({ pages: [german], customers: [ada] })).rejects.toThrow("not have: de");
      expect(await customers().listCustomers({ email: ADA })).toEqual([]);
      const lost = { ...about, hero: "unknown" };
      await expect(load({ pages: [lost] })).rejects.toThrow('The page "Our story"');
      await expect(load({ pictures: [{ id: "lost", file: "lost.png" }] })).rejects.toThrow(
        "lost.png is not next to the file",
      );
    });

    it("imports many customers together, new and known", async () => {
      await load({ customers: [ada] });
      const person = (n: number) => ({ email: `person-${n}@example.com`, firstName: `P${n}` });
      const many = [person(1), { ...ada, lastName: "Durand" }, person(2), person(3)];
      const report = await load({ customers: many });
      expect(report.customers).toEqual({ created: 3, updated: 1 });
      const known = await customers().listCustomers({}, { order: { email: "ASC" } });
      expect(known.map(({ email, last_name }) => [email, last_name])).toEqual([
        [ADA, "Durand"],
        ...[1, 2, 3].map((n) => [`person-${n}@example.com`, null]),
      ]);
    });

    it("never changes what a customer chose, nor brings back whom the store erased", async () => {
      const container = getContainer();
      const { profiles, privacy, eventStore } = await getRuntime(container);
      await load({ customers: [ada] });
      await profiles.setOptIn(ADA, false);
      const other = { ...home, address1: "4 Example Street", isDefaultShipping: true };
      const report = await load({
        customers: [{ ...ada, lastName: "Durand", addresses: [home, other] }],
      });
      expect(report.customers).toEqual({ created: 0, updated: 1 });
      const [known] = await customers().listCustomers({ email: ADA }, { relations: ["addresses"] });
      expect(known).toMatchObject({ last_name: "Durand", metadata: { marketing_opt_in: false } });
      expect(
        known!.addresses.map((row) => [row.address_1, row.is_default_shipping]).sort(),
      ).toEqual([
        ["3 Example Street", true],
        ["4 Example Street", false],
      ]);
      expect((await save("file.json")).content.customers[0]).not.toHaveProperty("marketing");

      // The account that a customer opens later has what was imported.
      const shopper = await signIn(new Shopper(api, publishableKey), container, ADA);
      const { data } = await shopper.get("/store/customers/me?fields=*addresses");
      expect(data.customer).toMatchObject({
        last_name: "Durand",
        company_name: "Example Ltd",
        phone: "+33600000000",
      });
      expect(data.customer.addresses).toHaveLength(2);
      const { content } = await save("account.json");
      expect(content.customers).toHaveLength(1);
      expect(content.customers[0]!.addresses).toHaveLength(2);

      await privacy.request(ADA, "ERASE", "en");
      const [request] = await eventStore.listPrivacyRequests({ kind: "ERASE" });
      await privacy.erase(ADA);
      await eventStore.updatePrivacyRequests({ id: request!.id, completed_at: new Date() });
      const after = await load({ customers: [ada] });
      expect(after.customers).toEqual({ created: 0, updated: 0 });
      expect(after.leftOut).toEqual([expect.stringContaining("1 customers asked")]);
      expect((await save("erased.json")).content.customers).toEqual([]);
    });
  },
});
