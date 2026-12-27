import { CdnError, type OutdatedPages } from "@modulerjs/config";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EdgeCache } from "./edge-cache.js";

/** @returns A cache in front of a store in two languages, what the CDN receives, and the waits. */
function edgeWith(purge = vi.fn(async (_pages: OutdatedPages | "all") => undefined)) {
  const wait = vi.fn(async () => undefined);
  return { edge: new EdgeCache({ purge }, ["en", "fr"], wait), purge, wait };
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
    purge.mockRejectedValueOnce(new CdnError("status 429", true));
    wait.mockImplementationOnce(async () => void edge.purge());
    await edge.purge(["lamp"]);
    expect(wait).toHaveBeenCalledTimes(1);
    expect(purge).toHaveBeenCalledTimes(2);
    expect(purge).toHaveBeenLastCalledWith("all");
    expect(logged).not.toHaveBeenCalled();
  });

  it("gives up after a few attempts, or at once when it is useless, and logs no secret", async () => {
    const busy = edgeWith(failing(new CdnError("status 503", true)));
    await busy.edge.purge();
    expect(busy.purge).toHaveBeenCalledTimes(5);
    const refused = edgeWith(failing(new CdnError("status 403", false)));
    await refused.edge.purge();
    expect(refused.purge).toHaveBeenCalledTimes(1);
    const broken = edgeWith(failing(new Error("key secret-token")));
    await broken.edge.purge();
    expect(logged.mock.calls).toEqual([
      ["The CDN did not forget the pages (status 503)"],
      ["The CDN did not forget the pages (status 403)"],
      ["The CDN did not forget the pages (unexpected error)"],
    ]);
    // The next change starts again.
    await refused.edge.purge();
    expect(refused.purge).toHaveBeenCalledTimes(2);
  });
});
