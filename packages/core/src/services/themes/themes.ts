import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { type PackageScript, type ThemeContent, themeContentProblems } from "@modulerjs/config";
import type { EmailLayout } from "@modulerjs/config/email";
import { listThemes, themeFolder } from "@modulerjs/config/theme";
import { plainLayout } from "../emails/plain-layout";

/** What the backend needs of a theme. */
export interface StoreTheme {
  /** Its name for people, and its version, as its `package.json` gives them. */
  title?: string;
  version?: string;
  /** The design of the emails. */
  emailLayout: EmailLayout;
  /** The texts and the pictures that the shop shows until the store has its own. */
  content: ThemeContent;
  /** Prepares the database for it, and deletes its data. */
  install?: PackageScript;
  remove?: PackageScript;
}

/** For a backend without a storefront: the emails are plain, and the shop has no text. */
const NO_THEME: StoreTheme = {
  emailLayout: plainLayout,
  content: {
    texts: {
      en: {
        "home.title": "Home",
        "home.description": "Our products",
        "blog.title": "Blog",
        "blog.description": "Our articles",
      },
    },
    pictures: [],
  },
};

/**
 * Read the themes of a store: the files `package.json`, `email/index.ts`, `content/index.ts`,
 * `install.ts` and `remove.ts` of each one.
 *
 * @param root The root of the store.
 * @returns The themes, by name.
 * @throws {Error} If a theme lacks one of the files, or has a mistake in its texts.
 */
export function loadThemes(root: string): Record<string, StoreTheme> {
  return Object.fromEntries(listThemes(root).map((name) => [name, loadTheme(root, name)]));
}

/**
 * Choose the theme of the store.
 *
 * @param themes The themes it has.
 * @param name The one it uses.
 * @returns The theme; plain emails and no text when the store has none.
 */
export function chooseTheme(
  themes: Readonly<Record<string, StoreTheme>> | undefined,
  name: string,
): StoreTheme {
  return (themes && Object.hasOwn(themes, name) && themes[name]) || NO_THEME;
}

/** @param root The root of the store. @param name A theme. @returns What the backend needs of it. */
function loadTheme(root: string, name: string): StoreTheme {
  const folder = themeFolder(root, name);
  const emailLayout = defaultOf(join(folder, "email", "index.ts"));
  if (typeof emailLayout !== "function") {
    throw new Error(`The theme "${name}" needs email/index.ts, with an EmailLayout by default`);
  }
  const content = defaultOf(join(folder, "content", "index.ts")) as ThemeContent | undefined;
  if (!content?.texts?.en || !Array.isArray(content.pictures)) {
    throw new Error(`The theme "${name}" needs content/index.ts, with a ThemeContent by default`);
  }
  const problems = themeContentProblems(content);
  if (problems.length > 0) throw new Error(`The theme "${name}": ${problems.join("; ")}`);
  const [install, remove] = ["install.ts", "remove.ts"].map((file) => {
    const script = defaultOf(join(folder, file));
    if (typeof script === "function") return script as PackageScript;
    throw new Error(
      `The theme "${name}" needs ${file}, with the result of defineScript by default`,
    );
  });
  const { version, title } = JSON.parse(readFileSync(join(folder, "package.json"), "utf8")) as Pick<
    StoreTheme,
    "title" | "version"
  >;
  return { emailLayout: emailLayout as EmailLayout, content, version, title, install, remove };
}

/** @param file A file. @returns What it exports by default; nothing when it does not exist. */
function defaultOf(file: string): unknown {
  return existsSync(file)
    ? (createRequire(file)(file) as { default?: unknown }).default
    : undefined;
}
