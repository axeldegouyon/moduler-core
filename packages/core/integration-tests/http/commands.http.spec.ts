import { Modules } from "@medusajs/framework/utils";
import { medusaIntegrationTestRunner } from "@medusajs/test-utils";
import catalog from "../app/catalog.json";
import {
  adminHeaders,
  APP,
  getRuntime,
  runCommand,
  seedStore,
  Shopper,
  signIn,
  TEST_ENV,
} from "./helpers";

const ADA = "ada@example.com";
const MUG = "sample-mug";
const text = { description: "", content: "", seo_title: null, seo_description: null };

medusaIntegrationTestRunner({
  cwd: APP,
  medusaConfigFile: APP,
  env: TEST_ENV,
  testSuite: ({ api, getContainer }) => {
    let shopper: Shopper;
    let publishableKey: string;
    beforeEach(async () => {
      ({ publishableKey } = await seedStore(getContainer(), catalog));
      shopper = new Shopper(api, publishableKey);
    });
    const run = (command: object) => runCommand(getContainer(), command);
    const products = () => getContainer().resolve(Modules.PRODUCT);
    const handles = async () => {
      const { data } = await shopper.get("/store/products?fields=handle");
      return (data.products as { handle: string }[]).map(({ handle }) => handle);
    };
    /** Add a page that shows a category. */
    const addPage = async (path: string, content: string, status: "DRAFT" | "PUBLISHED") => {
      const { pages } = await getRuntime(getContainer());
      const texts = { en: { ...text, path, title: `About ${path}`, content } };
      const draft = { type: "PAGE", role: null, tags: [], hero_media_id: null, status, texts };
      return pages.save(draft as never, "test");
    };
    /** Open a subscription of a customer to the mug, as an order does. */
    const subscribe = async (customer_id: string) => {
      const { subscriptionStore, supply } = await getRuntime(getContainer());
      const [mug] = await products().listProducts({ handle: MUG }, { relations: ["variants"] });
      const [method] = await supply.listSupplierShippingMethods({});
      return subscriptionStore.createSubscriptions({
        id: "subs_test",
        customer_id,
        variant_id: mug!.variants[0]!.id,
        shipping_method_id: method!.id,
        shipping_address_id: "address",
        payment_method_ref: "card",
        quantity: 1,
        interval_days: 30,
        next_renewal_on: "2099-01-01",
        amount: 10,
        currency_code: "eur",
        mandate_text: "I agree",
        mandate_version: "1",
        mandate_at: new Date(),
      } as never);
    };

    it("turns products, pages and features on and off, all in one command", async () => {
      const { id } = await addPage("story", "", "DRAFT");
      const [mug] = await products().listProducts({ handle: MUG });
      const about = { products: [mug!.id], pages: ["/story"], features: ["reviews"] };
      expect(await run({ action: "turn", isOn: false, ...about })).toEqual([
        "reviews is off",
        `The product "${MUG}" is a draft`,
        'The page "About story" is a draft',
      ]);
      expect(await handles()).not.toContain(MUG);
      expect((await getRuntime(getContainer())).config.flags.reviews).toBe(false);
      const on = { ...about, products: [MUG], pages: [id] };
      expect(await run({ action: "turn", isOn: true, ...on })).toHaveLength(3);
      expect(await handles()).toContain(MUG);
      const { pageStore } = await getRuntime(getContainer());
      expect((await pageStore.retrievePage(id)).status).toBe("PUBLISHED");
    });

    it("turns modules on and off, and changes the theme", async () => {
      const paypal = "local/modules/payment-paypal";
      const isOn = async () => {
        const { modules } = await getRuntime(getContainer());
        return (await modules.list()).find(({ name }) => name === "paypal")!.is_active;
      };
      expect(await run({ action: "turn", isOn: false, modules: [paypal] })).toEqual([
        `${paypal} is off`,
      ]);
      expect(await isOn()).toBe(false);
      await run({ action: "turn", isOn: true, modules: [paypal] });
      expect(await isOn()).toBe(true);

      const { config } = await getRuntime(getContainer());
      const refused = async (command: object) =>
        expect(run({ action: "turn", isOn: true, ...command })).rejects;
      await (await refused({ theme: "unknown" })).toThrow('no theme "unknown"');
      await (await refused({ modules: ["local/modules/email-lost"] })).toThrow("email-lost");
      await (await refused({ features: ["orders"] })).toThrow();
      await expect(run({ action: "turn", isOn: false, theme: config.theme })).rejects.toThrow(
        "always shows one theme",
      );
      expect(await run({ action: "turn", isOn: true, theme: config.theme })).toEqual([
        `The store shows the theme ${config.theme}`,
      ]);
    });

    it("says what was done before something fails", async () => {
      const said = run({ action: "turn", isOn: false, products: [MUG, "lost"] });
      await expect(said).rejects.toThrow('no product "lost"');
      expect(await handles()).not.toContain(MUG);
      await expect(run({ action: "turn", isOn: false, pages: ["lost"] })).rejects.toThrow(
        'no page "lost"',
      );
      await expect(run({ action: "destroy" })).rejects.toThrow();
    });

    it("removes a category: its products and what is under it stay", async () => {
      const container = getContainer();
      const [top, under] = catalog.categories.map(({ handle }) => handle);
      const store = products();
      const categories = await store.listProductCategories({ handle: [top!, under!] });
      const idOf = (handle: string) => categories.find((one) => one.handle === handle)!.id;
      const service = container.resolve(Modules.PRODUCT);
      await service.updateProductCategories(idOf(under!), { parent_category_id: idOf(top!) });
      const [mug] = await store.listProducts({ handle: MUG });
      await service.updateProducts(mug!.id, { category_ids: [idOf(top!), idOf(under!)] });
      await addPage("gifts", `{{products:${top}}}`, "PUBLISHED");
      await addPage("other", `{{products:${under}}}`, "PUBLISHED");

      expect(await run({ action: "remove", categories: [top] })).toEqual([
        `The category "${top}" is removed`,
        `One level up now: "${under}"`,
        'The page "About us" shows this category: change its text',
        'The page "About gifts" shows this category: change its text',
      ]);
      const [left] = await store.listProducts({ id: mug!.id }, { relations: ["categories"] });
      expect(left!.categories!.map(({ handle }) => handle)).toEqual([under]);
      const [child] = await store.listProductCategories({ handle: under });
      expect(child!.parent_category_id).toBeNull();
      expect(await handles()).toContain(MUG);
      await expect(run({ action: "remove", categories: [top] })).rejects.toThrow("no category");
    });

    it("removes products and pages, and tells who has a subscription", async () => {
      await subscribe("cus_test");
      const { id } = await addPage("story", "", "PUBLISHED");
      expect(await run({ action: "remove", products: [MUG], pages: ["story"] })).toEqual([
        `The product "${MUG}" is removed`,
        expect.stringContaining("Subscriptions to it: 1."),
        'The page "About story" is removed',
      ]);
      expect(await handles()).not.toContain(MUG);
      const { pageStore } = await getRuntime(getContainer());
      expect(await pageStore.listPages({ id })).toEqual([]);
      // The store needs its terms, once they are published.
      await run({ action: "turn", isOn: true, pages: ["terms-of-sale"] });
      const removal = run({ action: "remove", pages: ["terms-of-sale"] });
      await expect(removal).rejects.toThrow("needs this page");
    });

    describe("with people", () => {
      let customerId: string;
      beforeEach(async () => {
        const signedIn = await signIn(shopper, getContainer(), ADA);
        customerId = (await signedIn.get("/store/customers/me")).data.customer.id;
        await subscribe(customerId);
      });
      const customers = () => getContainer().resolve(Modules.CUSTOMER);
      const subscription = async () =>
        (await getRuntime(getContainer())).subscriptionStore.retrieveSubscription("subs_test");

      it("removes a customer with their subscriptions, and lets them come back", async () => {
        expect(await run({ action: "remove", accounts: ["ADA@example.com"] })).toEqual([
          expect.stringContaining(`The customer ${ADA} is removed`),
        ]);
        expect(await customers().listCustomers({ email: ADA })).toEqual([]);
        expect((await subscription()).status).toBe("CANCELLED");
        await expect(run({ action: "remove", accounts: [ADA] })).rejects.toThrow("Nobody has");
        const back = await signIn(new Shopper(api, publishableKey), getContainer(), ADA);
        const { data } = await back.get("/store/customers/me");
        expect(data.customer.id).not.toBe(customerId);
      });

      it("erases a customer when it is asked, for good", async () => {
        const [line] = await run({ action: "remove", accounts: [customerId], isErased: true });
        expect(line).toContain(`The data of ${ADA} is erased`);
        const [left] = await customers().listCustomers({ id: customerId });
        expect(left).toMatchObject({ email: `${customerId}@erased.invalid`, first_name: null });
        expect((await subscription()).status).toBe("CANCELLED");
        const { eventStore } = await getRuntime(getContainer());
        const [request] = await eventStore.listPrivacyRequests({ kind: "ERASE" });
        expect(request!.completed_at).not.toBeNull();
        await expect(run({ action: "remove", accounts: [customerId] })).rejects.toThrow("Nobody");
      });

      it("removes an operator, but never erases one, nor removes the last owner", async () => {
        const container = getContainer();
        const { email: owner } = await adminHeaders(container);
        const { email: manager } = await adminHeaders(container, true, "MANAGER");
        const remove = (name: string, more = {}) =>
          run({ action: "remove", accounts: [name], ...more });
        await expect(remove(owner)).rejects.toThrow("needs an owner");
        await expect(remove(manager, { isErased: true })).rejects.toThrow("is an operator");
        await customers().createCustomers({ email: manager });
        await expect(remove(manager)).rejects.toThrow("an operator and a customer");
        const { accountStore } = await getRuntime(container);
        const [account] = await accountStore.listOperatorAccounts({ email: manager });
        expect(await remove(account!.id)).toEqual([`The operator ${manager} is removed`]);
        expect(await accountStore.listOperatorAccounts({ email: manager })).toEqual([]);
        expect(await customers().listCustomers({ email: manager })).toHaveLength(1);
      });

      it("lists everything with the ids that the commands take", async () => {
        const { email } = await adminHeaders(getContainer());
        const types = ["category", "product", "page", "account", "feature"];
        const lines = await run({ action: "list", types });
        const [mug] = await products().listProducts({ handle: MUG });
        expect(lines).toContainEqual(expect.stringMatching(`^${mug!.id} +${MUG} +published +`));
        expect(lines).toContainEqual(expect.stringMatching(`^cus_\\w+ +${ADA} +customer$`));
        expect(lines).toContainEqual(expect.stringMatching(`^opacc_\\w+ +${email} +owner$`));
        expect(lines).toContainEqual(expect.stringMatching(/ terms-of-sale +draft +legal +/));
        expect(lines).toContainEqual(expect.stringMatching(/^subscriptions +on$/));
        expect(types.every((type) => lines.includes(`${type}:`))).toBe(true);
        expect(await run({ action: "list", types: ["feature"] })).toHaveLength(4);
      });
    });
  },
});
