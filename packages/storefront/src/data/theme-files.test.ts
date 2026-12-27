// @vitest-environment node
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ThemeFiles } from "./theme-files.js";

let root: string;
const write = (path: string, content: string) => {
  mkdirSync(join(root, "local/themes", path, ".."), { recursive: true });
  writeFileSync(join(root, "local/themes", path), content);
};
const get = (files: ThemeFiles, path: string) =>
  files.handle(new Request(`http://localhost:3000${path}`));

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "store-"));
  write("linen/index.ts", "");
  write("linen/theme.css", '@import "./styles/tokens.css";\nbody { margin: 0; }');
  write("linen/styles/tokens.css", "@font-face { src: url('../assets/text.woff2'); }");
  write("linen/assets/text.woff2", "font");
  write("linen/assets/secret.env", "KEY=1");
  write("wool/index.ts", "");
  write("wool/theme.css", "body { margin: 1rem; }");
});
afterEach(() => rmSync(root, { recursive: true }));

describe("ThemeFiles", () => {
  it("gives the styles of a theme in one file, that browsers keep", async () => {
    const files = new ThemeFiles(root);
    const answer = await get(files, files.stylesheet("linen"));
    expect(await answer.text()).toBe(
      '@font-face { src: url("assets/text.woff2"); }\nbody { margin: 0; }',
    );
    expect(answer.headers.get("content-type")).toContain("text/css");
    expect(answer.headers.get("cache-control")).toContain("immutable");
    expect(files.stylesheet("wool")).not.toBe(files.stylesheet("linen"));
  });

  it("gives its fonts and its pictures, and no other file", async () => {
    const files = new ThemeFiles(root);
    const base = files.stylesheet("linen").replace("theme.css", "");
    const font = await get(files, `${base}assets/text.woff2`);
    expect([font.status, font.headers.get("content-type")]).toEqual([200, "font/woff2"]);
    for (const path of ["index.ts", "assets/secret.env", "assets/other.png", "..%2F..%2Fa.png"]) {
      expect((await get(files, base + path)).status).toBe(404);
    }
    expect((await get(files, "/theme/silk/1/theme.css")).status).toBe(404);
  });

  it("changes the address with the files, and during development reads them again", () => {
    const before = new ThemeFiles(root).stylesheet("linen");
    const kept = new ThemeFiles(root, false);
    const live = new ThemeFiles(root, true);
    expect([kept.stylesheet("linen"), live.stylesheet("linen")]).toEqual([before, before]);
    write("linen/assets/text.woff2", "another font");
    expect(kept.stylesheet("linen")).toBe(before);
    expect(live.stylesheet("linen")).not.toBe(before);
  });

  it("falls back on another theme when the chosen one is gone", () => {
    expect(new ThemeFiles(root).choose("wool")).toBe("wool");
    expect(new ThemeFiles(root).choose("silk")).toBe("linen");
    rmSync(join(root, "local/themes"), { recursive: true });
    expect(() => new ThemeFiles(root).choose("linen")).toThrow("has no theme");
  });
});
