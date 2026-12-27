import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { listThemes, themeFolder } from "./theme.js";

describe("the themes of a store", () => {
  let root: string;
  beforeEach(() => (root = mkdtempSync(join(tmpdir(), "themes-"))));
  afterEach(() => rmSync(root, { recursive: true }));

  it("are the folders that hold one", () => {
    expect(listThemes(root)).toEqual([]);
    for (const name of ["linen", "atelier", "notes"]) {
      mkdirSync(join(root, "local/themes", name), { recursive: true });
    }
    for (const name of ["linen", "atelier"])
      writeFileSync(join(root, "local/themes", name, "index.ts"), "");
    expect(listThemes(root)).toEqual(["atelier", "linen"]);
    expect(themeFolder(root, "linen")).toBe(join(root, "local/themes/linen"));
  });

  it("are named when the config asks for another one", () => {
    expect(() => themeFolder(root, "linen")).toThrow("local/themes/ has: none");
    mkdirSync(join(root, "local/themes/linen"), { recursive: true });
    writeFileSync(join(root, "local/themes/linen/index.ts"), "");
    expect(() => themeFolder(root, "linnen")).toThrow('"linnen", but local/themes/ has: linen');
    expect(() => themeFolder(root, "../linen")).toThrow("local/themes/ has: linen");
  });
});
