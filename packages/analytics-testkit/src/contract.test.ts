import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { StoreConfig } from "@modulerjs/config";
import { sandboxTrackers } from "@modulerjs/module-analytics-sandbox/browser";
import { SandboxSink } from "@modulerjs/module-analytics-sandbox/server";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { sampleContact, sinkContract, type SinkHarness, trackerContract } from "./contract.js";

const folder = mkdtempSync(join(tmpdir(), "moduler-sandbox-"));
afterAll(() => rmSync(folder, { recursive: true }));
const config = {
  integrations: [{ family: "analytics", name: "sandbox", settings: { folder } }],
} as unknown as StoreConfig;

const harness = (): SinkHarness => {
  const sink = new SandboxSink({ config });
  return {
    sink,
    received: () => sink.received.map((event) => JSON.stringify(event)),
    refuse: () => {
      sink.isDown = true;
    },
  };
};

describe("the sink of the analytics sandbox", () => {
  for (const { name, run } of sinkContract(harness)) it(name, run);

  it("writes one line for each event", () => {
    const [line] = readFileSync(join(folder, "events.jsonl"), "utf8").split("\n");
    expect(JSON.parse(line!)).toMatchObject({ name: "order.placed" });
  });
});

describe("the tracker of the analytics sandbox", () => {
  beforeEach(() => {
    // This package runs in Node, where a page is any object.
    globalThis.window = {} as typeof window;
  });
  const contract = trackerContract(() => ({
    trackers: sandboxTrackers({} as never),
    recorded: () => window.modulerSandbox?.length ?? 0,
  }));
  for (const { name, run } of contract) it(name, run);
});

describe("the contract", () => {
  it("catches a tool that receives a readable email", async () => {
    const leaky = (): SinkHarness => {
      const base = harness();
      return { ...base, received: () => [sampleContact.email] };
    };
    const check = sinkContract(leaky).find(({ name }) => name.includes("never gives"))!;
    await expect(check.run()).rejects.toThrow("readable");
  });
});
