import onCatalogChanged, { config } from "../subscribers/catalog-changed";

const steps: string[] = [];
let refresh: (change?: object) => Promise<void>;
jest.mock("../runtime", () => ({
  getRuntime: () => ({
    storefrontCache: { expireCatalog: (change?: object) => refresh(change) },
  }),
}));

/** @param cache Medusa's cache, or undefined without Redis. @returns What a subscriber receives. */
const event = (cache?: object, name = "product.updated") =>
  ({ container: { resolve: () => cache }, event: { name, data: { id: "x" } } }) as never;

describe("a change of the catalog", () => {
  beforeEach(() => {
    steps.length = 0;
    refresh = async () => void steps.push("pages");
  });

  it("forgets the products of the backend before the pages are rebuilt", async () => {
    await onCatalogChanged(
      event({ clear: async ({ tags }: { tags: string[] }) => void steps.push(...tags) }),
    );
    expect(steps).toEqual(["Product:list:*", "pages"]);
  });

  it("does not hold back the next event while the pages are rebuilt", async () => {
    refresh = () => new Promise(() => {});
    await expect(onCatalogChanged(event())).resolves.toBeUndefined();
  });

  it("works without a cache in the backend", async () => {
    await onCatalogChanged(event());
    expect(steps).toEqual(["pages"]);
  });

  it.each([
    ["product.deleted", { productIds: ["x"] }],
    ["product-variant.updated", { variantIds: ["x"] }],
    ["product-category.updated", undefined],
    ["price-list.prices_changed", undefined],
    ["translation.updated", undefined],
  ])("tells what %s is about", async (name, change) => {
    const changes: unknown[] = [];
    refresh = async (given) => void changes.push(given);
    await onCatalogChanged(event(undefined, name));
    expect(changes).toEqual([change]);
  });

  it("covers sales, which change prices without changing a product", () => {
    expect(config.event).toEqual(
      expect.arrayContaining(["price-list.updated", "price-list.prices_removed"]),
    );
  });
});
