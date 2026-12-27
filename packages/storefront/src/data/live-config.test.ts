import { describe, expect, it, vi } from "vitest";
import { storeConfig } from "../testing/fixtures.js";
import { LiveConfig } from "./live-config.js";

describe("LiveConfig", () => {
  it("reads the config of the backend, which it keeps until something changes", async () => {
    const call = vi.fn().mockResolvedValue(storeConfig());
    const { read } = new LiveConfig({ call });
    expect(await read()).toMatchObject({ identity: { name: "Example" } });
    expect(call).toHaveBeenCalledWith("/store/moduler/config", { cacheTags: ["settings"] });
  });
});
