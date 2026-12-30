// @vitest-environment node
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { writeShop } from "./write-shop.js";

let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "moduler-shop-"));
});
afterEach(() => rmSync(root, { recursive: true }));

/** @param files Files to add to the store, from its root. */
function add(...files: string[]): void {
  for (const file of files) {
    mkdirSync(dirname(join(root, file)), { recursive: true });
    writeFileSync(join(root, file), "");
  }
}
const APP = "apps/storefront/src";
const PAGES = `${APP}/app/[locale]/(shop)/(modules)`;
const read = (file: string) => readFileSync(join(root, file), "utf8");
const theme = (name: string) => read(`apps/storefront/dist/themes/${name}.ts`);

const GIFTS = "local/modules/gifts/src/shop";
const SHOP = [
  `${GIFTS}/index.ts`,
  `${GIFTS}/styles.css`,
  `${GIFTS}/pages/gifts/index.tsx`,
  `${GIFTS}/pages/g/[code].tsx`,
  `${GIFTS}/slots/product.after.tsx`,
  `${GIFTS}/slots/account.tsx`,
];

describe("a store with a theme only", () => {
  it("has the screens of the core, and nothing of a module", () => {
    add("local/themes/linen/index.ts");
    writeShop(root);
    expect(theme("linen")).toContain('import { CartPage as part3 } from "@moduler/storefront";');
    expect(theme("linen")).toContain("parts: []");
    expect(read(`apps/storefront/dist/themes/linen-screens.tsx`)).not.toContain("next/dynamic");
    expect(read(`apps/storefront/dist/themes.ts`)).toContain(
      '"linen": () => import("./themes/linen")',
    );
  });
});

describe("a store with a module", () => {
  beforeEach(() => add("local/themes/linen/index.ts", "local/themes/oak/index.ts", ...SHOP));

  it("has the pages of the module at their addresses, in each theme", () => {
    writeShop(root);
    const page = read(`${PAGES}/g/[code]/page.tsx`);
    expect(page).toContain("local/modules/gifts/src/shop/pages/g/[code]");
    expect(page).toContain('folder: "gifts", path: "/g/[code]"');
    expect(read(`${PAGES}/gifts/page.tsx`)).toContain('path: "/gifts"');
  });

  it("draws on the server what a page shows, and loads what a screen shows when it does", () => {
    writeShop(root);
    expect(theme("linen")).toContain('{ name: "product.after", folder: "gifts"');
    expect(theme("linen")).not.toContain('"account", folder');
    expect(read(`apps/storefront/dist/modules.css`)).toContain(
      '@import "../../../local/modules/gifts/src/shop/styles.css";',
    );
    const screens = read(`apps/storefront/dist/themes/linen-screens.tsx`);
    expect(screens).toMatch(/name: "account", folder: "gifts", Component: dynamic\(/);
  });

  it("uses what a theme replaces, and leaves the rest out of the build", () => {
    add(
      "local/themes/oak/overrides/core/cart.tsx",
      "local/themes/oak/overrides/gifts/slots/product.after.tsx",
      "local/themes/oak/overrides/gifts/pages/g/[code].tsx",
    );
    writeShop(root);
    expect(theme("oak")).toContain("themes/oak/overrides/core/cart.tsx");
    expect(theme("oak")).not.toContain("CartPage");
    expect(theme("oak")).not.toContain("modules/gifts/src/shop/slots/product.after");
    expect(theme("linen")).toContain("modules/gifts/src/shop/slots/product.after");
    // The other theme still shows the page of the module.
    expect(read(`${PAGES}/g/[code]/page.tsx`)).toContain("own:");
    add("local/themes/linen/overrides/gifts/pages/g/[code].tsx");
    writeShop(root);
    expect(read(`${PAGES}/g/[code]/page.tsx`)).not.toContain("own:");
  });

  it("refuses a file that replaces nothing, unless its module is gone", () => {
    add("local/themes/oak/overrides/core/basket.tsx");
    expect(() => writeShop(root)).toThrow("local/themes/oak/overrides/core/basket.tsx");
    rmSync(join(root, "local/themes/oak/overrides/core/basket.tsx"));
    add("local/themes/oak/overrides/raffle/pages/raffle.tsx");
    expect(() => writeShop(root)).not.toThrow();
  });

  it("refuses two modules with the same page", () => {
    add("local/modules/raffle/src/shop/pages/gifts.tsx");
    expect(() => writeShop(root)).toThrow("Two modules have the page /gifts/page.tsx");
  });

  it("forgets a module that is gone, and leaves what did not change", () => {
    writeShop(root);
    const themes = join(root, `apps/storefront/dist/themes.ts`);
    const before = statSync(themes).mtimeMs;
    rmSync(join(root, "local/modules/gifts"), { recursive: true });
    writeShop(root);
    expect(() => read(`${PAGES}/gifts/page.tsx`)).toThrow("ENOENT");
    expect(theme("linen")).toContain("parts: []");
    expect(statSync(themes).mtimeMs).toBe(before);
  });
});
