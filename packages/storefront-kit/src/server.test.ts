// @vitest-environment node
import { defineIntegration, z } from "@modulerjs/config";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createStorefront } from "./server.js";
import { baseConfig } from "./testing/fixtures.js";

const network = defineIntegration({
  family: "cdn",
  name: "network",
  settings: z.strictObject({}),
  secrets: () => ["NETWORK_TOKEN"],
});

/** @returns A storefront whose environment names a CDN. */
const open = (cdns?: Parameters<typeof createStorefront>[0]["cdns"]) =>
  createStorefront({
    config: {
      ...baseConfig(),
      integrations: [
        {
          family: "cdn",
          name: network.name,
          settings: {},
          secrets: network.secrets!({}),
          purposes: [],
          receivesEvents: false,
          origins: {},
          browserSettings: null,
        },
      ],
    },
    backendUrl: "http://backend.test",
    publishableKey: "pk_sample",
    contentDirectory: "content",
    cdns,
  });

describe("the CDN of a storefront", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("is refused without an adapter or its secret, by name", () => {
    expect(() => open()).toThrow('"network" has no adapter');
    expect(() => open({ network: vi.fn() })).toThrow("NETWORK_TOKEN: ");
  });

  it("is built from the store and its environment", () => {
    vi.stubEnv("NETWORK_TOKEN", "secret-token");
    const create = vi.fn(() => ({ purge: async () => undefined }));
    open({ network: create });
    expect(create).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ env: expect.objectContaining({ NETWORK_TOKEN: "secret-token" }) }),
    );
  });
});
