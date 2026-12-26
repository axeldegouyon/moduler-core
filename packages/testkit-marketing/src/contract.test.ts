import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { StoreConfig } from "@modulerjs/config";
import { SandboxMarketing } from "@modulerjs/module-marketing-sandbox/server";
import { afterAll, describe, expect, it } from "vitest";
import { marketingContract, type MarketingHarness } from "./contract.js";

const folder = mkdtempSync(join(tmpdir(), "moduler-sandbox-"));
afterAll(() => rmSync(folder, { recursive: true }));
const config = {
  integrations: [{ family: "marketing", name: "sandbox", settings: { folder } }],
} as unknown as StoreConfig;

const harness = () => {
  const gateway = new SandboxMarketing({ config });
  return {
    gateway,
    receivedEvents: () => gateway.events.map(({ event }) => event.eventId),
    refuse: () => {
      gateway.isDown = true;
    },
  };
};

describe("the marketing sandbox", () => {
  for (const { name, run } of marketingContract(harness)) it(name, run);
});

describe("the contract", () => {
  it("catches a tool that takes its own failure for an empty list", async () => {
    const quiet = (): MarketingHarness => {
      const base = harness();
      const list = base.gateway.listOptOuts.bind(base.gateway);
      base.gateway.listOptOuts = (emails) => list(emails).catch(() => []);
      return base;
    };
    const check = marketingContract(quiet).find(({ name }) => name.includes("refuses,"))!;
    await expect(check.run()).rejects.toThrow("opt-out");
  });
});
