import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, afterEach, beforeAll, beforeEach, expect, it } from "vitest";
import { countsRequests, type Operator, SETTINGS, TestStore } from "../support/index.js";

const SECRET = "a-secret-shared-with-the-storefront";

interface Refresh {
  url: string;
  secret: unknown;
  body: {
    products: { id: string; handle: string; paths: { locale: string; path: string }[] }[];
    categories: { id: string; paths: object[] }[];
  } | null;
}

let storefront: Server;
let refreshes: Refresh[] = [];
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
  await new Promise<void>((resolve) => storefront.listen(0, "127.0.0.1", resolve));
});
afterAll(() => new Promise((resolve) => storefront.close(resolve)));

let store: TestStore;
let manager: Operator;
let products: Map<string, string>;
beforeEach(async () => {
  store = await TestStore.open({
    // 100 reads a minute.
    answers: { settings: { ...SETTINGS, "security.requestsPerMinute": 5 } },
    env: {
      STOREFRONT_URL: `http://127.0.0.1:${(storefront.address() as AddressInfo).port}`,
      STOREFRONT_REVALIDATE_SECRET: SECRET,
      ...countsRequests(),
    },
  });
  manager = await store.operator("MANAGER");
  const rows = await store.db.selectFrom("product").select(["id", "handle"]).execute();
  products = new Map(rows.map(({ id, handle }) => [handle, id]));
  await store.work();
  refreshes = [];
});
afterEach(() => store?.close());

/** Changes something, and waits for what the storefront hears of it. */
const change = async (path: string, body?: object): Promise<Refresh> => {
  refreshes = [];
  const { status } = await (body
    ? manager.post(`/admin/${path}`, body)
    : manager.delete(`/admin/${path}`));
  expect(status).toBe(204);
  await store.work();
  expect(refreshes).toHaveLength(1);
  return refreshes[0]!;
};
const handles = ({ body }: Refresh) => body?.products.map(({ handle }) => handle).sort();

it("names the product that changed, the bundle that holds it, and their categories", async () => {
  const texts = { en: { title: "Better mug" } };
  const refresh = await change(`products/${products.get("sample-mug")}`, { texts });
  expect(refresh).toMatchObject({ url: "/api/store/revalidate?what=catalog", secret: SECRET });
  expect(handles(refresh)).toEqual(["sample-mug", "sample-set"]);
  expect(refresh.body!.categories).toHaveLength(2);
  expect(refresh.body!.categories[0]!.paths).toHaveLength(3);
});

it("names the old addresses of a product, and those of one that was deleted", async () => {
  const id = products.get("sample-mug")!;
  const own = ({ body }: Refresh) => [
    ...new Set(body!.products.find((row) => row.id === id)!.paths.map(({ path }) => path)),
  ];
  const renamed = await change(`products/${id}`, { texts: { en: { path: "cup" } } });
  expect(own(renamed).sort()).toEqual(["cup", "sample-mug", "tasse-d-exemple"]);
  await change(`products/${products.get("sample-set")}`);
  const removed = await change(`products/${id}`);
  expect(handles(removed)).toContain("sample-mug");
  expect(own(removed)).toContain("cup");
});

it("names the products of a category that changed", async () => {
  const { categories } = (await manager.get("/admin/categories")).data;
  const { body } = await change(`categories/${categories[0].id}`, {
    texts: { en: { name: "Renamed" } },
  });
  // The whole catalog shows it, in the menu.
  expect(body).toBeNull();
});

it("answers the stock of now", async () => {
  const id = products.get("sample-bowl")!;
  const variant_id = await store.variantId("BOWL");
  const read = async () => (await store.shopper.get(`/store/products/${id}/stock`)).data.stock;
  const before = await read();
  expect(JSON.stringify(before)).toContain(variant_id);
  const { levels } = (await manager.get("/admin/product-physical/stock?q=BOWL")).data;
  const { location_id } = levels[0];
  const level = { variant_id, location_id, on_hand: 0 };
  expect((await manager.post("/admin/product-physical/stock", { levels: [level] })).status).toBe(
    204,
  );
  expect(await read()).not.toEqual(before);
});

it("ranks the products by units sold, then the recent ones, without the drafts", async () => {
  const best = async () =>
    (await store.shopper.get("/store/products/best-sellers")).data.products.map(
      ({ handle, paths }: { handle?: string; paths: { en: string } }) => handle ?? paths.en,
    );
  await store.shopper.buy([
    { sku: "MUG", quantity: 1 },
    { sku: "BOWL", quantity: 3 },
  ]);
  await store.features.products.countSold();
  expect((await best()).slice(0, 2)).toEqual(["sample-bowl", "sample-mug"]);
  expect(await best()).toHaveLength(products.size);
  await change(`products/${products.get("sample-bowl")}`, { status: "DRAFT" });
  expect(await best()).not.toContain("sample-bowl");
  expect((await best())[0]).toBe("sample-mug");
});

it("limits a visitor who reads too much, not the pages of the storefront", async () => {
  const path = `/store/products/${products.get("sample-mug")}`;
  const statuses = async (ip: string, secret?: string) => {
    const headers = { "x-forwarded-for": ip, ...(secret && { "x-moduler-storefront": secret }) };
    const answers = await Promise.all(
      Array.from({ length: 110 }, () => store.shopper.call("GET", path, undefined, headers)),
    );
    return new Set(answers.map(({ status }) => status));
  };
  expect(await statuses("203.0.113.8", SECRET)).toEqual(new Set([200]));
  expect(await statuses("203.0.113.9", "a-guess")).toEqual(new Set([200, 429]));
  expect(await statuses("203.0.113.7")).toEqual(new Set([200, 429]));
});
