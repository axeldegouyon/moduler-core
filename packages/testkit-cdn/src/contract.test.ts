import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CdnError, labelsOf, labelsToForget, type StoreConfig } from "@modulerjs/config";
import { SandboxCdn } from "@modulerjs/module-cdn-sandbox/server";
import { afterAll, describe, expect, it } from "vitest";
import { cdnContract, type CdnHarness } from "./contract.js";

const folder = mkdtempSync(join(tmpdir(), "moduler-sandbox-"));
afterAll(() => rmSync(folder, { recursive: true }));
const config = {
  integrations: [{ family: "cdn", name: "sandbox", settings: { folder } }],
} as unknown as StoreConfig;

const harness = () => {
  const cdn = new SandboxCdn({ config });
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
