import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, relative, sep } from "node:path";
import { MODULES_FOLDER } from "@moduler/contracts";
import { SCREEN_SLOTS } from "../shop.js";

const APP = "apps/storefront";
const THEMES_FOLDER = "local/themes";
/** Where the pages of the modules are written, inside the layout of the theme: Next looks there only. */
const PAGES = `${APP}/src/app/[locale]/(shop)/(modules)`;
/** Where the lists of what is installed are written. */
const LISTS = `${APP}/dist`;

/** The components of the core screens, by the name of the file that replaces each one. */
const SCREENS = {
  account: "AccountPage",
  cart: "CartPage",
  "cart-drawer": "CartDrawer",
  checkout: "Checkout",
  "checkout-return": "CheckoutReturn",
  consent: "ConsentBanner",
  "order-confirmed": "OrderConfirmation",
  "order-status": "OrderStatusPage",
  "privacy-request": "PrivacyRequestPage",
  "sign-in": "SignInPage",
  withdrawal: "WithdrawalPage",
};

/** A file that is written for Next. */
interface Written {
  /** From the root of the store. */
  path: string;
  text: string;
}

/** What a module shows: its folder, and its pages or its slots, without `.tsx`. */
interface Shown {
  folder: string;
  kind: "pages" | "slots";
  name: string;
}

/** @param folder A folder. @returns The names in it, in order; none when it does not exist. */
const list = (folder: string): string[] =>
  existsSync(folder) ? readdirSync(folder, { recursive: true, encoding: "utf8" }).sort() : [];

/** @param root The root of a store. @param folder A folder in it. @returns The folders inside. */
const foldersOf = (root: string, folder: string): string[] =>
  existsSync(join(root, folder))
    ? readdirSync(join(root, folder), { withFileTypes: true })
        .filter((entry) => entry.isDirectory() || entry.isSymbolicLink())
        .map(({ name }) => name)
        .sort()
    : [];

/** @param text Any text. @returns It, as the code of a string. */
const quote = (text: string): string => JSON.stringify(text);

/** Writes the imports of one file: each name is used once. */
class Imports {
  readonly #lines: string[] = [];

  /** @param from The file that imports, from the root of the store. */
  constructor(private readonly from: string) {}

  /** @param file A file of the store. @returns Its address in an import. */
  pathTo(file: string): string {
    return relative(dirname(this.from), file).split(sep).join("/");
  }

  /** @param what What to import, with `%` for its name. @param source Where from. @returns The name. */
  add(what: string, source: string): string {
    const name = `part${this.#lines.length}`;
    this.#lines.push(`import ${what.replaceAll("%", name)} from ${quote(source)};`);
    return name;
  }

  /** @returns The imports, one per line. */
  toString(): string {
    return this.#lines.join("\n");
  }
}

/** Finds what the modules show, and what the themes replace. */
class ShopFiles {
  readonly modules: readonly string[];
  readonly themes: readonly string[];
  readonly #shown: readonly Shown[];

  /** @param root The root of the store. */
  constructor(private readonly root: string) {
    this.modules = foldersOf(root, MODULES_FOLDER);
    this.themes = foldersOf(root, THEMES_FOLDER);
    this.#shown = this.modules.flatMap((folder) =>
      (["pages", "slots"] as const).flatMap((kind) =>
        list(join(root, MODULES_FOLDER, folder, "src/shop", kind))
          .filter((file) => file.endsWith(".tsx"))
          .map((file) => ({ folder, kind, name: file.slice(0, -4).split(sep).join("/") })),
      ),
    );
  }

  /** @param kind Pages or slots. @returns Those of every module. */
  shown(kind: Shown["kind"]): readonly Shown[] {
    return this.#shown.filter((one) => one.kind === kind);
  }

  /** @param shown What a module shows. @returns The file of the module. */
  own({ folder, kind, name }: Shown): string {
    return `${MODULES_FOLDER}/${folder}/src/shop/${kind}/${name}.tsx`;
  }

  /** @param theme A theme. @param shown What a module shows. @returns The file of the theme for it. */
  override(theme: string, { folder, kind, name }: Shown): string | null {
    return this.find(`${THEMES_FOLDER}/${theme}/overrides/${folder}/${kind}/${name}.tsx`);
  }

  /** @param file A file of the store. @returns It, or null when it does not exist. */
  find(file: string): string | null {
    return existsSync(join(this.root, file)) ? file : null;
  }

  /**
   * Refuse what a theme replaces and nobody shows, such as a wrong name: it would do nothing.
   *
   * @throws {Error} With the files.
   */
  check(): void {
    const known = new Set([
      ...Object.keys(SCREENS).map((name) => `core/${name}.tsx`),
      ...this.#shown.map(({ folder, kind, name }) => `${folder}/${kind}/${name}.tsx`),
    ]);
    // A module can be removed while the theme still has something for it.
    const folders = new Set(["core", ...this.modules]);
    const wrong = this.themes.flatMap((theme) =>
      list(join(this.root, THEMES_FOLDER, theme, "overrides"))
        .map((file) => file.split(sep).join("/"))
        .filter((file) => file.endsWith(".tsx") && folders.has(file.split("/")[0]!))
        .filter((file) => !known.has(file))
        .map((file) => `${THEMES_FOLDER}/${theme}/overrides/${file}`),
    );
    if (wrong.length > 0) {
      throw new Error(`These files replace nothing that the shop shows: ${wrong.join(", ")}`);
    }
  }
}

/** @param files What is installed. @returns The list of the modules, and their styles. */
function modulesFiles(files: ShopFiles): Written[] {
  const [path, stylesPath] = [`${LISTS}/modules.ts`, `${LISTS}/modules.css`];
  const [imports, styles] = [new Imports(path), new Imports(stylesPath)];
  const entries: string[] = [];
  const sheets: string[] = [];
  for (const folder of files.modules) {
    const shop = `${MODULES_FOLDER}/${folder}/src/shop`;
    const entry = files.find(`${shop}/index.ts`);
    if (entry) {
      const name = imports.add("%", imports.pathTo(entry));
      entries.push(`{ folder: ${quote(folder)}, entry: ${name} },`);
    }
    const style = files.find(`${shop}/styles.css`);
    if (style) sheets.push(`@import ${quote(styles.pathTo(style))};`);
  }
  const type = `import type { ShopModule } from "@moduler/storefront/shop";`;
  const code = `export const modules: readonly ShopModule[] = [${entries.join("\n")}];`;
  return [
    { path, text: [type, imports, code].join("\n") },
    { path: stylesPath, text: sheets.join("\n") },
  ];
}

/** @param theme A theme. @param files What is installed. @returns The two files that build it. */
function themeFiles(theme: string, files: ShopFiles): Written[] {
  const path = `${LISTS}/themes/${theme}.ts`;
  const browserPath = `${LISTS}/themes/${theme}-screens.tsx`;
  const imports = new Imports(path);
  const fileOf = (shown: Shown) => files.override(theme, shown) ?? files.own(shown);
  const isInScreen = ({ name }: Shown) => (SCREEN_SLOTS as readonly string[]).includes(name);
  const slots = files.shown("slots");
  const part = ({ folder, name }: Shown, component: string) =>
    `{ name: ${quote(name)}, folder: ${quote(folder)}, Component: ${component} },`;

  const design = imports.add("%", imports.pathTo(`${THEMES_FOLDER}/${theme}/index.ts`));
  const wrapper = imports.add("{ Slots as % }", `./${theme}-screens`);
  const screens = Object.entries(SCREENS).map(([name, component]) => {
    const own = files.find(`${THEMES_FOLDER}/${theme}/overrides/core/${name}.tsx`);
    const used = own
      ? imports.add("%", imports.pathTo(own))
      : imports.add(`{ ${component} as % }`, "@moduler/storefront");
    return `${quote(name)}: ${used},`;
  });
  const parts = slots
    .filter((shown) => !isInScreen(shown))
    .map((shown) => part(shown, imports.add("%", imports.pathTo(fileOf(shown)))));

  const browser = new Imports(browserPath);
  const lazyParts = slots
    .filter(isInScreen)
    .map((shown) => part(shown, `dynamic(() => import(${quote(browser.pathTo(fileOf(shown)))}))`));
  return [
    {
      path,
      text: [
        `import type { BuiltTheme } from "@moduler/storefront/theme";`,
        imports,
        // A theme reads the texts that it asks for, and nothing else knows their names.
        `const built: BuiltTheme = {`,
        `theme: ${design} as unknown as BuiltTheme["theme"],`,
        `Slots: ${wrapper},`,
        `screens: { ${screens.join("\n")} },`,
        `parts: [${parts.join("\n")}],`,
        `};`,
        `export default built;`,
      ].join("\n"),
    },
    {
      path: browserPath,
      text: [
        `"use client";`,
        ...(lazyParts.length > 0 ? [`import dynamic from "next/dynamic";`] : []),
        `import { type SlotPart, SlotProvider } from "@moduler/storefront";`,
        `import type { ReactNode } from "react";`,
        // Each part is loaded when a screen shows it.
        `const parts: readonly SlotPart[] = [${lazyParts.join("\n")}];`,
        `export const Slots = ({ children }: { children: ReactNode }) => (`,
        `<SlotProvider parts={parts}>{children}</SlotProvider>`,
        `);`,
      ].join("\n"),
    },
  ];
}

/** @param files What is installed. @returns What loads the theme that the store shows. */
function themesFile(files: ShopFiles): Written {
  const loaders = files.themes.map(
    (theme) => `${quote(theme)}: () => import(${quote(`./themes/${theme}`)}),`,
  );
  return {
    path: `${LISTS}/themes.ts`,
    text: [
      `import type { BuiltTheme } from "@moduler/storefront/theme";`,
      `export const themes: Readonly<Record<string, () => Promise<{ default: BuiltTheme }>>> = {`,
      ...loaders,
      `};`,
    ].join("\n"),
  };
}

/** @param shown The page of a module. @param files What is installed. @returns The file of its route. */
function pageFile(shown: Shown, files: ShopFiles): Written {
  const address = shown.name.replace(/(^|\/)index$/, "");
  const path = `${PAGES}/${address}/page.tsx`;
  const imports = new Imports(path);
  const loader = imports.add("{ modulePage as % }", "@/lib/pages");
  const own = files.themes.map((theme) => ({ theme, file: files.override(theme, shown) }));
  const themes = own.flatMap(({ theme, file }) =>
    file ? [`${quote(theme)}: ${imports.add("* as %", imports.pathTo(file))},`] : [],
  );
  // What every theme replaces is not in the build.
  const isUsed = themes.length < files.themes.length || files.themes.length === 0;
  const module = isUsed && imports.add("* as %", imports.pathTo(files.own(shown)));
  return {
    path,
    text: [
      imports,
      `const route = ${loader}({`,
      `folder: ${quote(shown.folder)}, path: ${quote(`/${address}`)},`,
      ...(module ? [`own: ${module},`] : []),
      `themes: { ${themes.join("\n")} },`,
      `});`,
      `export const generateMetadata = route.generateMetadata;`,
      // Built at the first visit, then kept and refreshed.
      `export const generateStaticParams = () => [];`,
      `export default route.Page;`,
    ].join("\n"),
  };
}

/**
 * Write what Next needs to build the shop with the modules and the themes of the store: a page for
 * each page of a module, and which file draws each screen in each theme. Everything is chosen
 * here, so the shop looks for nothing while it runs, and has nothing that it does not show.
 *
 * @param root The root of the store.
 * @throws {Error} If two modules have the same page, or a theme replaces something that does not
 *   exist.
 */
export function writeShop(root: string): void {
  const files = new ShopFiles(root);
  files.check();
  const written = [
    ...modulesFiles(files),
    themesFile(files),
    ...files.themes.flatMap((theme) => themeFiles(theme, files)),
    ...files.shown("pages").map((page) => pageFile(page, files)),
  ];
  const texts = new Map<string, string>();
  for (const { path, text } of written) {
    if (texts.has(path)) throw new Error(`Two modules have the page ${path.slice(PAGES.length)}`);
    texts.set(path, `/* Written when the shop is built: a change here is lost. */\n${text}\n`);
  }
  for (const folder of [LISTS, PAGES]) removeOthers(root, folder, texts);
  for (const [path, text] of texts) {
    const file = join(root, path);
    // Next starts again after each file that changes, and reads its config several times.
    if (existsSync(file) && readFileSync(file, "utf8") === text) continue;
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, text);
  }
}

/** Delete what was written for a module or a theme that is gone. */
function removeOthers(root: string, folder: string, kept: ReadonlyMap<string, string>): void {
  for (const file of list(join(root, folder))) {
    const path = `${folder}/${file.split(sep).join("/")}`;
    if (/\.(tsx?|css)$/.test(file) && !kept.has(path)) rmSync(join(root, path));
  }
}
