import type { OutdatedPages } from "@modulerjs/config";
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
const failing = (error: Error) => vi.fn(() => Promise.reject(error));

describe("EdgeCache", () => {
  let logged: ReturnType<typeof vi.spyOn>;
  beforeEach(() => (logged = vi.spyOn(console, "error").mockImplementation(() => undefined)));
  afterEach(() => vi.restoreAllMocks());

  it("forgets the pages of a product, the lists and the home page, in every language", async () => {
    const { edge, purge } = edgeWith();
    await edge.purge(["lamp"]);
    expect(purge).toHaveBeenCalledExactlyOnceWith({
      prefixes: [
        "/en/categories",
        "/en/products/lamp",
        "/en/bundles/lamp",
        "/fr/categories",
        "/fr/products/lamp",
        "/fr/bundles/lamp",
      ],
      paths: ["/en", "/fr"],
    });
  });

  it("joins the changes that come while it is busy", async () => {
    const { edge, purge } = edgeWith();
    await Promise.all([edge.purge(["a"]), edge.purge(["b"]), edge.purge(["c"])]);
    const products = purge.mock.calls.map(([pages]) =>
      (pages as OutdatedPages).prefixes.filter((path) => path.startsWith("/en/products/")),
    );
    expect(products).toEqual([["/en/products/a"], ["/en/products/b", "/en/products/c"]]);
  });

  it("tries again when the CDN asks to wait, with what changed meanwhile", async () => {
    const { edge, purge, wait } = edgeWith();
    purge.mockRejectedValueOnce(new BackendError(503, "status 429"));
    wait.mockImplementationOnce(async () => void edge.purge());
    await edge.purge(["lamp"]);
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
