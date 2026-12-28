import { mkdtemp, readdir, readFile, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Modules } from "@medusajs/framework/utils";
import { medusaIntegrationTestRunner } from "@medusajs/test-utils";
import type { StoreFileInputOf, StoreFileOf, StoreFileType } from "@moduler/config";
import sharp from "sharp";
import catalog from "../app/catalog.json";
import {
  adminHeaders,
  APP,
  exportStoreFile,
  getRuntime,
  importStoreFiles,
  operators,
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

/** A variant that no product of the sample catalog has. */
const own = { sku: "TWO", title: "Two", weightG: 10, prices: { eur: 1 } };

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

    /** Write the lists of a type in a file, and import it. */
    const load = async <Type extends StoreFileType>(
      type: Type,
      lists: Omit<StoreFileInputOf<Type>, "type">,
    ) => {
      const path = join(folder, `input-${type}.json`);
      await writeFile(path, JSON.stringify({ type, ...lists }));
      const [report] = await importStoreFiles(getContainer(), [{ path, type }]);
      return report!;
    };
    const save = async <Type extends StoreFileType>(type: Type, name = `${type}.json`) => {
      const path = join(folder, name);
      const report = await exportStoreFile(getContainer(), { type, path });
      const content = JSON.parse(await readFile(path, "utf8")) as StoreFileOf<Type>;
      return { path, report, content };
    };
    const customers = () => getContainer().resolve(Modules.CUSTOMER);

    it("gives back everything that it was given", async () => {
      const [mug, ...others] = catalog.products;
      const seo = {
        en: { path: "a-mug", title: "A mug to keep" },
        fr: { path: "une-tasse", description: "Une tasse" },
      };
      const words = { fr: { ...catalog.words.fr, Size: "Taille", Large: "Grande" } };
      const categories = [
        { ...catalog.categories[0]!, published: false, seo },
        { ...catalog.categories[1]!, description: "To drink" },
      ];
      const products = [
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
      ] as NonNullable<StoreFileInputOf<"product">["products"]>;
      const pictures = [
        { id: "picture-of-a-mug", file: "mug.png", name: "A mug", alt: { en: "A red mug" } },
      ];
      expect(await load("category", { categories })).toEqual({
        ...{ type: "category", done: { categories: { created: 2, updated: 0 } }, leftOut: [] },
      });
      const { attributes } = catalog as StoreFileInputOf<"product">;
      expect(await load("product", { attributes, words, products })).toEqual({
        ...{ type: "product", done: { products: { created: 4, updated: 0 } }, leftOut: [] },
      });
      expect((await load("page", { pages: [about], pictures })).done.pages!.created).toBe(1);

      const first = {
        product: await save("product", "first.json"),
        category: await save("category", "first-categories.json"),
        page: await save("page", "first-pages.json"),
      };
      const { product, category, page } = first;
      expect(Object.values(first).flatMap(({ report }) => report.leftOut)).toEqual([]);
      expect((await stat(product.path)).mode & 0o077).toBe(0);
      const byHandle = <T extends { handle: string }>(list: T[]) =>
        [...list].sort((a, b) => (a.handle < b.handle ? -1 : 1));
      expect(category.content.categories).toMatchObject(byHandle(categories));
      expect(category.content).not.toHaveProperty("products");
      const [copied, address] = product.content.products.find(
        ({ handle }) => handle === mug!.handle,
      )!.images as [string, string];
      expect(address).toBe("https://example.com/mug.webp");
      expect(copied).toMatch(/^first-pictures\/mug-[0-9a-f]{12}\.png$/);
      expect(await readFile(join(folder, copied))).toEqual(await readFile(join(folder, "mug.png")));
      expect(product.content.products).toMatchObject(
        byHandle(products).map((one) => ({
          ...one,
          ...(one.images && { images: [copied, address] }),
          variants: one.variants.map(({ components, ...variant }) => ({
            ...variant,
            ...(components && { components: expect.arrayContaining(components) }),
          })),
        })),
      );
      expect(product.content.words).toEqual(words);
      expect(product.content.attributes).toEqual(catalog.attributes);
      expect(page.content.pages.find(({ texts }) => texts.en?.path === "our-story")).toEqual(about);
      expect(page.content.pictures).toEqual([
        {
          ...pictures[0]!,
          file: expect.stringMatching(/^first-pages-pictures\/picture-[0-9a-f]{12}\.webp$/),
        },
      ]);

      // The same store again, in the wrong order: nothing is there twice, and nothing changes.
      const again = await importStoreFiles(getContainer(), [page, product, category]);
      const updated = (count: number) => ({ created: 0, updated: count });
      expect(again.map(({ done, leftOut }) => ({ ...done, leftOut }))).toEqual([
        { categories: updated(2), leftOut: [] },
        { products: updated(4), leftOut: [] },
        { pages: updated(page.content.pages.length), leftOut: [] },
      ]);
      const second = await save("product", "second.json");
      const renamed = JSON.stringify(product.content).replaceAll("first-pic", "second-pic");
      expect(second.content).toEqual(JSON.parse(renamed));
      expect(await readdir(join(folder, "second-pictures"))).toEqual(
        await readdir(join(folder, "first-pictures")),
      );
      expect((await save("category", "again.json")).content).toEqual(category.content);
      await expect(save("product", "first.json")).rejects.toThrow("EEXIST");
    });

    it("takes a product without the categories that the store lacks, and says so", async () => {
      const [mug] = catalog.products;
      const [tea, cups] = catalog.categories;
      await load("category", { categories: [{ ...cups!, parent: "gone" }] }).then((report) =>
        expect(report.leftOut).toEqual([
          `The category "${cups!.handle}" comes without its parent "gone"`,
        ]),
      );
      const { attributes, words } = catalog as StoreFileInputOf<"product">;
      const named = { ...mug!, categories: [cups!.handle, tea!.handle, "lost"] };
      const report = await load("product", {
        ...{ attributes, words, products: [named, { ...named, handle: "two", variants: [own] }] },
      } as StoreFileInputOf<"product">);
      expect(report.done.products).toEqual({ created: 2, updated: 0 });
      expect(report.leftOut).toEqual([
        `The store has no category "${tea!.handle}": products that come without it: 2`,
        'The store has no category "lost": products that come without it: 2',
      ]);
      const { content } = await save("product");
      expect(content.products.map(({ categories }) => categories)).toEqual([
        [cups!.handle],
        [cups!.handle],
      ]);
      const loop = ["a", "b"].map((handle, index) => ({
        ...{ handle, name: handle, parent: ["b", "a"][index]! },
      }));
      await expect(load("category", { categories: loop })).rejects.toThrow("each other's parents");
      const unsafe = {
        ...{ handle: "unsafe", title: "Unsafe" },
        variants: [{ ...own, sku: "NEW" }],
      };
      await expect(load("product", { products: [unsafe] })).rejects.toThrow(
        'The product "unsafe": Product safety information is incomplete',
      );
    });

    it("refuses a file of another type, before anything changes", async () => {
      const container = getContainer();
      const file = async (name: string, content: unknown) => {
        await writeFile(join(folder, name), JSON.stringify(content));
        return join(folder, name);
      };
      const people = await file("people.json", { type: "account", customers: [ada] });
      const wrong = await file("wrong.json", { type: "page", pages: [] });
      const none = await file("none.json", { customers: [ada] });
      const mistakes = await file("mistakes.json", { type: "product", products: [{ title: 3 }] });
      const load = (path: string, type: StoreFileType) =>
        importStoreFiles(container, [
          { path: people, type: "account" },
          { path, type },
        ]);
      await expect(load(wrong, "product")).rejects.toThrow('holds the type "page", not "product"');
      await expect(load(none, "account")).rejects.toThrow('with the key "type": "category"');
      await expect(load(mistakes, "product")).rejects.toThrow(/products\.0\.title: /);
      expect(await customers().listCustomers({ email: ADA })).toEqual([]);
    });

    it("moves the people of a store, with their role and their password", async () => {
      const container = getContainer();
      const auth = container.resolve(Modules.AUTH);
      const email = "Owner@Example.com";
      const password = "a password of a test";
      await operators().createOperator(container, { email, password });
      const { accounts, accountStore } = await getRuntime(container);
      const [{ id }] = await accountStore.listOperatorAccounts({ email: email.toLowerCase() });
      await accounts.change(id, { first_name: "Olga", phone: "+33611223344" }, "test");
      const invited = await accountStore.createOperatorAccounts({
        ...{ email: "invited@example.com", role: "SUPPORT" },
      });
      await load("account", { customers: [ada] });

      const { path, content, report } = await save("account");
      expect(report).toEqual({
        ...{ type: "account", written: { customers: 1, operators: 1 } },
        leftOut: [expect.stringContaining("invited@example.com (they have no password yet)")],
      });
      expect(content.customers).toEqual([ada]);
      const owner = content.operators[0]!;
      expect(owner).toMatchObject({ email: "owner@example.com", role: "OWNER", firstName: "Olga" });
      expect(JSON.stringify(content)).not.toContain(password);
      expect((await stat(path)).mode & 0o077).toBe(0);

      // Another store: the owner signs in there with the password that they have.
      const signIn = (body: { email: string; password: string }) =>
        auth.authenticate("emailpass", { body } as never);
      const mover = { ...owner, email: "moved@example.com", role: "MANAGER" as const };
      const added = await load("account", { operators: [mover, { ...owner, role: "SUPPORT" }] });
      expect(added.done.operators).toEqual({ created: 1, updated: 1 });
      expect(added.leftOut).toEqual([
        "The operator owner@example.com keeps the role OWNER, not SUPPORT",
      ]);
      expect((await signIn({ email: mover.email, password })).success).toBe(true);
      expect((await signIn({ email: mover.email, password: "another one" })).success).toBe(false);
      const [moved] = await accountStore.listOperatorAccounts({ email: mover.email });
      expect(moved).toMatchObject({ role: "MANAGER", phone: "+33611223344" });
      expect(await accounts.roleOf(moved!.user_id!)).toBe("MANAGER");

      // A file never replaces the password of someone who is there, nor finishes an invitation.
      const { email: other } = await adminHeaders(container);
      const again = { ...mover, passwordHash: owner.passwordHash, email: other };
      const taken = { ...mover, email: invited.email };
      const kept = await load("account", { operators: [again, taken] });
      expect(kept.done.operators).toEqual({ created: 0, updated: 1 });
      expect(kept.leftOut).toHaveLength(2);
      expect((await signIn({ email: other, password })).success).toBe(false);
      await expect(
        load("account", { operators: [{ ...mover, passwordHash: password }] }),
      ).rejects.toThrow("operators.0.passwordHash");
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
      expect((await load("page", { pages: [terms(true)] })).done.pages).toEqual({
        created: 0,
        updated: 1,
      });
      const saved = await find("terms");
      expect(saved).toMatchObject({ status: "PUBLISHED", role: "terms", updated_by: "import" });
      expect(saved.texts.map(({ locale }) => locale).sort()).toEqual(["en", "fr"]);
      const { leftOut, done } = await load("page", { pages: [terms(false)] });
      expect(done.pages).toEqual({ created: 0, updated: 0 });
      expect(leftOut).toEqual([expect.stringContaining('The draft "New terms"')]);
      expect((await find("terms")).status).toBe("PUBLISHED");

      // Nothing of a file is written when it names a language that the store lacks.
      const german = { ...about, hero: null, texts: { de: about.texts.fr } };
      await expect(load("page", { pages: [about, german] })).rejects.toThrow("not have: de");
      expect(await pageStore.listPageTexts({ path: "our-story" })).toEqual([]);
      const lost = { ...about, hero: "unknown" };
      await expect(load("page", { pages: [lost] })).rejects.toThrow('The page "Our story"');
      await expect(load("page", { pictures: [{ id: "lost", file: "lost.png" }] })).rejects.toThrow(
        "lost.png is not next to the file",
      );
    });

    it("imports many customers together, new and known", async () => {
      await load("account", { customers: [ada] });
      const person = (n: number) => ({ email: `person-${n}@example.com`, firstName: `P${n}` });
      const many = [person(1), { ...ada, lastName: "Durand" }, person(2), person(3)];
      const report = await load("account", { customers: many });
      expect(report.done.customers).toEqual({ created: 3, updated: 1 });
      const known = await customers().listCustomers({}, { order: { email: "ASC" } });
      expect(known.map(({ email, last_name }) => [email, last_name])).toEqual([
        [ADA, "Durand"],
        ...[1, 2, 3].map((n) => [`person-${n}@example.com`, null]),
      ]);
    });

    it("never changes what a customer chose, nor brings back whom the store erased", async () => {
      const container = getContainer();
      const { profiles, privacy, eventStore } = await getRuntime(container);
      await load("account", { customers: [ada] });
      await profiles.setOptIn(ADA, false);
      const other = { ...home, address1: "4 Example Street", isDefaultShipping: true };
      const report = await load("account", {
        customers: [{ ...ada, lastName: "Durand", addresses: [home, other] }],
      });
      expect(report.done.customers).toEqual({ created: 0, updated: 1 });
      const [known] = await customers().listCustomers({ email: ADA }, { relations: ["addresses"] });
      expect(known).toMatchObject({ last_name: "Durand", metadata: { marketing_opt_in: false } });
      expect(
        known!.addresses.map((row) => [row.address_1, row.is_default_shipping]).sort(),
      ).toEqual([
        ["3 Example Street", true],
        ["4 Example Street", false],
      ]);
      expect((await save("account", "file.json")).content.customers[0]).not.toHaveProperty(
        "marketing",
      );

      // The account that a customer opens later has what was imported.
      const shopper = await signIn(new Shopper(api, publishableKey), container, ADA);
      const { data } = await shopper.get("/store/customers/me?fields=*addresses");
      expect(data.customer).toMatchObject({
        last_name: "Durand",
        company_name: "Example Ltd",
        phone: "+33600000000",
      });
      expect(data.customer.addresses).toHaveLength(2);
      const { content } = await save("account");
      expect(content.customers).toHaveLength(1);
      expect(content.customers[0]!.addresses).toHaveLength(2);

      await privacy.request(ADA, "ERASE", "en");
      const [request] = await eventStore.listPrivacyRequests({ kind: "ERASE" });
      await privacy.erase(ADA);
      await eventStore.updatePrivacyRequests({ id: request!.id, completed_at: new Date() });
      const after = await load("account", { customers: [ada] });
      expect(after.done.customers).toEqual({ created: 0, updated: 0 });
      expect(after.leftOut).toEqual([expect.stringContaining("1 customers asked")]);
      expect((await save("account", "erased.json")).content.customers).toEqual([]);
    });
  },
});
