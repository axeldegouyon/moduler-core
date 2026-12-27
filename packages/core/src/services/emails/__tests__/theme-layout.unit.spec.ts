import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { themeEmailLayout } from "../theme-layout";

describe("the emails of a theme", () => {
  let root: string;
  const write = (file: string, text: string) => {
    mkdirSync(join(root, "themes/linen/email"), { recursive: true });
    writeFileSync(join(root, "themes/linen", file), text);
  };
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "store-"));
    write("index.ts", "");
  });
  afterEach(() => rmSync(root, { recursive: true }));

  it("have the design that the theme exports", () => {
    write("email/index.ts", "module.exports = { default: () => 'drawn' };");
    expect(themeEmailLayout(root, "linen")({} as never)).toBe("drawn");
  });

  it("stop the backend at its start when there is none", () => {
    expect(() => themeEmailLayout(root, "silk")).toThrow("themes/ has: linen");
    expect(() => themeEmailLayout(root, "linen")).toThrow("needs email/index.ts");
    write("email/index.ts", "module.exports = {};");
    expect(() => themeEmailLayout(root, "linen")).toThrow("needs email/index.ts");
  });
});
