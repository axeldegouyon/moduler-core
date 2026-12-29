import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CdnError, labelsOf, labelsToForget } from "@moduler/config";
import { SandboxCdn } from "@moduler/module-cdn-sandbox/server";
import { afterAll, describe, expect, it } from "vitest";
import { cdnContract, type CdnHarness, checkVisitors } from "./contract.js";

const folder = mkdtempSync(join(tmpdir(), "moduler-sandbox-"));
afterAll(() => rmSync(folder, { recursive: true }));
const settings = { folder };

const harness = () => {
  const cdn = new SandboxCdn({ settings });
  return {
    cdn,
    hasForgotten: (path: string) =>
      cdn.purges.some((pages) =>
        labelsToForget(pages).some((label) => labelsOf(path).includes(label)),
      ),
    fail: (how: string) => {
      cdn.failure = new CdnError(how, how !== "refused");
    },
    secrets: [],
  };
};

describe("the CDN sandbox", () => {
  for (const { name, run } of cdnContract(harness)) it(name, run);
});

describe("the contract", () => {
  it("catches a CDN that forgets only what fits in a request", async () => {
    const short = (): CdnHarness => {
      const base = harness();
      const purge = base.cdn.purge.bind(base.cdn);
      base.cdn.purge = (pages) =>
        purge(pages === "all" ? "all" : { ...pages, prefixes: pages.prefixes.slice(0, 100) });
      return base;
    };
    const check = cdnContract(short).find(({ name }) => name.includes("more pages"))!;
    await expect(check.run()).rejects.toThrow("still there");
  });
});

it("refuses networks that would let anyone choose their address", () => {
  checkVisitors({ header: "CF-Connecting-IP", networks: ["173.245.48.0/20", "2400:cb00::/32"] });
  for (const networks of [[], ["0.0.0.0/0"], ["::/0"], ["173.245.48.0"], ["10.0.0.0/33"]]) {
    expect(() => checkVisitors({ networks })).toThrow();
  }
  expect(() => checkVisitors({ header: "X\nY", networks: ["10.0.0.0/8"] })).toThrow("header");
});
