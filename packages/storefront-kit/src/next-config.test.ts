// @vitest-environment node
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { themeAlias } from "./next-config.js";

describe("the theme of the storefront", () => {
  let root: string;
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "store-"));
    mkdirSync(join(root, "themes/linen"), { recursive: true });
    writeFileSync(join(root, "themes/linen/index.ts"), "");
    vi.spyOn(process, "cwd").mockReturnValue(join(root, "apps/storefront"));
  });
  afterEach(() => rmSync(root, { recursive: true }));

  it("is the one that the store config names", () => {
    expect(themeAlias({ theme: "linen" }, root)).toEqual({ "@theme/*": "../../themes/linen/*" });
  });

  it("stops the build when it does not exist", () => {
    expect(() => themeAlias({ theme: "silk" }, root)).toThrow("themes/ has: linen");
  });
});
