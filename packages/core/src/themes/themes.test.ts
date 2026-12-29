import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { chooseTheme, loadThemes } from "./themes.js";

const TEXTS = {
  "home.title": "Lamps",
  "home.description": "All lamps",
  "articles.title": "Articles",
  "articles.description": "News",
};

describe("the themes of a store", () => {
  let root: string;
  const write = (file: string, text: string) => {
    const path = join(root, "local/themes/linen", file);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, text);
  };
  const writeContent = (texts: object) =>
    write("content/index.ts", `export default { texts: ${JSON.stringify(texts)}, pictures: [] };`);
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "store-"));
    write("index.ts", "");
    write(
      "package.json",
      '{ "name": "@moduler/theme-linen", "title": "Linen", "version": "1.0.0" }',
    );
    write("email/index.ts", "export default () => 'drawn';");
    writeContent({ en: TEXTS });
    for (const file of ["install.ts", "remove.ts"]) {
      write(file, "export default async () => undefined;");
    }
  });
  afterEach(() => rmSync(root, { recursive: true }));

  it("give the design of the emails and the texts of the shop", () => {
    const { emailLayout, content, install, remove, ...about } = chooseTheme(
      loadThemes(root),
      "linen",
    );
    expect(about).toEqual({ title: "Linen", version: "1.0.0" });
    expect([install, remove]).toEqual([expect.any(Function), expect.any(Function)]);
    expect(emailLayout({} as never)).toBe("drawn");
    expect(content.texts.en!["home.title"]).toBe("Lamps");
  });

  it("leave a backend without a storefront with plain emails", () => {
    expect(chooseTheme(undefined, "linen").content.pictures).toEqual([]);
    expect(chooseTheme(loadThemes(root), "constructor").emailLayout).toBeInstanceOf(Function);
  });

  it("stop the backend at its start when a text is missing", () => {
    writeContent({ en: TEXTS, fr: { ...TEXTS, "home.title": "" } });
    expect(() => loadThemes(root)).toThrow('The theme "linen": fr: "home.title" has no text');
  });

  it("stop the backend at its start when a file is missing", () => {
    writeContent({});
    expect(() => loadThemes(root)).toThrow("needs content/index.ts");
    rmSync(join(root, "local/themes/linen/email"), { recursive: true });
    expect(() => loadThemes(root)).toThrow("needs email/index.ts");
  });

  it("stop the backend at its start when a script is missing", () => {
    rmSync(join(root, "local/themes/linen/remove.ts"));
    expect(() => loadThemes(root)).toThrow("needs remove.ts");
  });
});
