import type { OutdatedPages } from "@moduler/contracts";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { labels, liveConfig, storeConfig } from "../testing/fixtures.js";
import { BackendError } from "./backend.js";
import { EdgeCache } from "./edge-cache.js";

const [europe] = storeConfig().regions;
const setup = { locales: ["en", "fr"], regions: [europe!] };

/** @returns A cache in front of a store in two languages, what the backend receives, the waits. */
function edgeWith(
  purge = vi.fn(async (_pages: OutdatedPages | "all") => undefined),
  modules = [{ module: labels }],
) {
  const wait = vi.fn(async () => undefined);
  const call = (_path: string, request?: { body?: Record<string, unknown> }) =>
    purge(request!.body!.pages as OutdatedPages);
  const config = liveConfig({ setup, modules });
  return { edge: new EdgeCache({ call: call as never }, config, wait), purge, wait };
}
/** @param path Where a product is in English. @returns A change of this product. */
const changed = (path: string) => ({
  products: [
    {
      id: path,
      handle: path,
      paths: [
        { locale: "en", path },
        { locale: "fr", path: `${path}-fr` },
        // The store no longer shows this language.
        { locale: "de", path: `${path}-de` },
      ],
    },
  ],
  categories: [{ id: "cat_1", paths: [{ locale: "fr", path: "lampes" }] }],
});
const failing = (error: Error) => vi.fn(() => Promise.reject(error));

describe("EdgeCache", () => {
  let logged: ReturnType<typeof vi.spyOn>;
  beforeEach(() => (logged = vi.spyOn(console, "error").mockImplementation(() => undefined)));
  afterEach(() => vi.restoreAllMocks());

  it("forgets the pages of a product, its categories and the home page, in every language", async () => {
    const { edge, purge } = edgeWith();
    await edge.purge(changed("lamp"));
    expect(purge).toHaveBeenCalledExactlyOnceWith({
      prefixes: [
        ...["/products/lamp", "/bundles/lamp"],
        ...["/fr/produits/lamp-fr", "/fr/bundles/lamp-fr", "/fr/categories/lampes"],
      ],
      paths: ["/", "/fr"],
    });
  });

  it("joins the changes that come while it is busy", async () => {
    const { edge, purge } = edgeWith();
    await Promise.all([
      edge.purge(changed("a")),
      edge.purge(changed("b")),
      edge.purge(changed("c")),
    ]);
    const products = purge.mock.calls.map(([pages]) =>
      (pages as OutdatedPages).prefixes.filter((path) => path.startsWith("/products/")),
    );
    expect(products).toEqual([["/products/a"], ["/products/b", "/products/c"]]);
  });

  it("tries again when the CDN asks to wait, with what changed meanwhile", async () => {
    const { edge, purge, wait } = edgeWith();
    purge.mockRejectedValueOnce(new BackendError(503, "status 429"));
    wait.mockImplementationOnce(async () => void edge.purge());
    await edge.purge(changed("lamp"));
    expect(wait).toHaveBeenCalledTimes(1);
    expect(purge).toHaveBeenCalledTimes(2);
    expect(purge).toHaveBeenLastCalledWith("all");
    expect(logged).not.toHaveBeenCalled();
  });

  it("gives up after a few attempts, or at once when it is useless", async () => {
    const busy = edgeWith(failing(new BackendError(503, "status 503")));
    await busy.edge.purge();
    expect(busy.purge).toHaveBeenCalledTimes(5);
    const refused = edgeWith(failing(new BackendError(422, "status 403")));
    await refused.edge.purge();
    expect(refused.purge).toHaveBeenCalledTimes(1);
    expect(logged.mock.calls).toEqual([
      ["The CDN did not forget the pages: status 503"],
      ["The CDN did not forget the pages: status 403"],
    ]);
    // The next change starts again.
    await refused.edge.purge();
    expect(refused.purge).toHaveBeenCalledTimes(2);
  });

  it("asks nothing in a store without a CDN", async () => {
    const { edge, purge } = edgeWith(undefined, []);
    expect(await edge.isUsed()).toBe(false);
    await edge.purge();
    expect(purge).not.toHaveBeenCalled();
  });
});
