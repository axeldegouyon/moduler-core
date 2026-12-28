import { createServer, type Server } from "node:http";
import { medusaIntegrationTestRunner } from "@medusajs/test-utils";
import { Modules } from "@medusajs/framework/utils";
import catalog from "../app/catalog.json";
import {
  adminHeaders,
  APP,
  eventually,
  LIMITS_ENV,
  seedStore,
  SETTINGS,
  Shopper,
  TEST_ENV,
} from "./helpers";

const PORT = 45_871;
const SECRET = "a-secret-shared-with-the-storefront";

interface Refresh {
  url: string;
  secret: unknown;
  body: {
    products: { id: string; handle: string; paths: { locale: string; path: string }[] }[];
    categories: { id: string; paths: object[] }[];
  } | null;
}

medusaIntegrationTestRunner({
  cwd: APP,
  medusaConfigFile: APP,
  env: {
    ...TEST_ENV,
    ...LIMITS_ENV,
    STOREFRONT_URL: `http://127.0.0.1:${PORT}`,
    STOREFRONT_REVALIDATE_SECRET: SECRET,
  },
  testSuite: ({ api, getContainer }) => {
    let storefront: Server;
    let refreshes: Refresh[];
    let shopper: Shopper;
    let publishableKey: string;
    let config: object;
    let products: Map<string, string>;

    beforeAll(async () => {
      storefront = createServer((request, response) => {
        let text = "";
        request.on("data", (part) => (text += part));
        request.on("end", () => {
          const { url = "", headers } = request;
          const secret = headers["x-moduler-revalidate"];
          refreshes.push({ url, secret, body: text ? JSON.parse(text) : null });
          response.writeHead(204).end();
        });
      });
      await new Promise<void>((resolve) => storefront.listen(PORT, "127.0.0.1", resolve));
    });
    afterAll(() => new Promise((resolve) => storefront.close(resolve)));
    beforeEach(async () => {
      refreshes = [];
      ({ publishableKey } = await seedStore(getContainer(), catalog, {
        // 100 reads a minute.
        settings: { ...SETTINGS, "security.requestsPerMinute": 5 },
      }));
      shopper = new Shopper(api, publishableKey);
      ({ config } = await adminHeaders(getContainer()));
      const rows = await getContainer().resolve(Modules.PRODUCT).listProducts({});
      products = new Map(rows.map(({ id, handle }) => [handle, id]));
      // The import refreshes the pages too, and so do its events.
      await new Promise((resolve) => setTimeout(resolve, 2_500));
      refreshes = [];
    });

    const admin = (path: string, body: object) => api.post(`/admin/${path}`, body, config);
    const nextRefresh = () => eventually(async () => refreshes[0]);
    const handles = ({ body }: Refresh) => body?.products.map(({ handle }) => handle).sort();

    it("names the product that changed, the bundle that holds it, and their categories", async () => {
      await admin(`products/${products.get("sample-mug")}`, { title: "Better mug" });
      const refresh = await nextRefresh();
      expect(refresh).toMatchObject({
        url: "/api/store/revalidate?what=catalog",
        secret: SECRET,
      });
      expect(handles(refresh)).toEqual(["sample-mug", "sample-set"]);
      expect(refresh.body!.categories).toHaveLength(2);
      expect(refresh.body!.categories[0]!.paths).toHaveLength(2);
    });

    it("names the old addresses of a product, and those of one that was deleted", async () => {
      const id = products.get("sample-mug")!;
      await admin(`moduler/seo/products/${id}`, { texts: { en: { path: "cup" } } });
      const own = ({ body }: Refresh) =>
        body!.products.find((row) => row.id === id)!.paths.map(({ path }) => path);
      expect(own(await nextRefresh())).toEqual(["cup", "tasse-d-exemple", "sample-mug"]);
      refreshes = [];
      await api.delete(`/admin/products/${id}`, config);
      expect(own(await nextRefresh())).toContain("cup");
    });

    it("still names a product that was deleted, and the one of a variant", async () => {
      const id = products.get("sample-bowl")!;
      const { data } = await api.get(`/admin/products/${id}?fields=variants.id`, config);
      const [variant] = data.product.variants;
      await admin(`products/${id}/variants/${variant.id}`, { title: "Big bowl" });
      expect(handles(await nextRefresh())).toEqual(["sample-bowl", "sample-set"]);
      refreshes = [];
      await api.delete(`/admin/products/${id}`, config);
      expect(handles(await nextRefresh())).toContain("sample-bowl");
    });

    it("refreshes the whole catalog after a change of a category", async () => {
      const { data } = await api.get("/admin/product-categories", config);
      await admin(`product-categories/${data.product_categories[0].id}`, { name: "Renamed" });
      expect((await nextRefresh()).body).toBeNull();
    });

    it("answers the stock of now", async () => {
      const id = products.get("sample-bowl")!;
      // The fields of `readStock` in the storefront package.
      const fields = encodeURIComponent(
        "id,variants.id,variants.manage_inventory,variants.allow_backorder,+variants.inventory_quantity",
      );
      const read = async () =>
        (await shopper.get(`/store/products/${id}?fields=${fields}`)).data.product.variants[0];
      expect(await read()).toMatchObject({
        manage_inventory: true,
        allow_backorder: false,
        inventory_quantity: 20,
      });
      const inventory = getContainer().resolve(Modules.INVENTORY);
      const [item] = await inventory.listInventoryItems({ sku: "BOWL" });
      const [level] = await inventory.listInventoryLevels({ inventory_item_id: item.id });
      await inventory.updateInventoryLevels([
        { inventory_item_id: item.id, location_id: level.location_id, stocked_quantity: 0 },
      ]);
      expect((await read()).inventory_quantity).toBe(0);
    });

    it("ranks the products by units sold, then the recent ones, without the drafts", async () => {
      const best = async () =>
        (await shopper.get("/store/moduler/products/best-sellers")).data.products.map(
          ({ paths }: { paths: { en: string } }) => paths.en,
        );
      await shopper.buy([
        { sku: "MUG", quantity: 1 },
        { sku: "BOWL", quantity: 3 },
      ]);
      expect((await best()).slice(0, 2)).toEqual(["sample-bowl", "sample-mug"]);
      expect((await best()).length).toBe(products.size);
      await admin(`products/${products.get("sample-bowl")}`, { status: "draft" });
      expect(await best()).not.toContain("sample-bowl");
      expect((await best())[0]).toBe("sample-mug");
    });

    it("limits a visitor who reads too much, not the pages of the storefront", async () => {
      const path = `/store/moduler/products/${products.get("sample-mug")}`;
      const statuses = async (secret?: string) => {
        const headers = {
          "x-publishable-api-key": publishableKey,
          "x-forwarded-for": secret === undefined ? "203.0.113.7" : "203.0.113.8",
          ...(secret && { "x-moduler-storefront": secret }),
        };
        const answers = await Promise.all(
          Array.from({ length: 110 }, () => api.get(path, { headers, validateStatus: () => true })),
        );
        return new Set(answers.map(({ status }) => status));
      };
      expect(await statuses(SECRET)).toEqual(new Set([200]));
      expect(await statuses("a-guess")).toEqual(new Set([200, 429]));
      expect(await statuses()).toEqual(new Set([200, 429]));
    });
  },
});
