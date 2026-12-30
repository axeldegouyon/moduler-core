import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, extname, join, relative, sep } from "node:path";
import { listThemes, themeFolder } from "@moduler/contracts/theme";

/** The files that a theme may give to browsers, besides its styles. */
const TYPES: Readonly<Record<string, string>> = {
  ".avif": "image/avif",
  ".jpg": "image/jpeg",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".webp": "image/webp",
  ".woff2": "font/woff2",
};
const STYLES = "theme.css";
const ASSETS = "assets";
const IMPORT = /@import\s+["'](\.[^"']+)["'];/g;
const ADDRESS = /url\(\s*["']?(\.[^"')]+)["']?\s*\)/g;

/** A theme, as browsers receive it. */
interface PreparedTheme {
  styles: string;
  /** Changes with the files, so that browsers keep them for ever. */
  version: string;
}

/**
 * Serves the styles of the themes, their fonts and their pictures. The admin chooses the theme while
 * the store runs, so its styles cannot be part of the pages like those of the application.
 */
export class ThemeFiles {
  readonly #prepared = new Map<string, PreparedTheme>();

  /**
   * @param root The root of the store.
   * @param isDevelopment Whether the files change while the store runs.
   */
  constructor(
    private readonly root: string,
    private readonly isDevelopment = process.env.NODE_ENV === "development",
  ) {}

  /**
   * Choose the theme that draws the store.
   *
   * @param name The one the operators chose.
   * @returns This one, or the first one when `local/themes/` no longer has it: a store without its theme
   *   still sells.
   * @throws {Error} If the store has no theme.
   */
  choose(name: string): string {
    const themes = listThemes(this.root);
    const chosen = themes.includes(name) ? name : themes[0];
    if (!chosen) throw new Error("The folder local/themes/ has no theme");
    return chosen;
  }

  /** @param name A theme. @returns The address of its styles. */
  stylesheet(name: string): string {
    return `/theme/${name}/${this.prepare(name).version}/${STYLES}`;
  }

  /**
   * Answer a request for a file of a theme.
   *
   * @param request A request for `/theme/<name>/<version>/<file>`.
   * @returns The file. It is kept for ever, because its address changes with the theme.
   */
  readonly handle = async (request: Request): Promise<Response> => {
    const [, , name = "", , ...parts] = new URL(request.url).pathname.split("/");
    const missing = new Response(null, { status: 404 });
    if (!listThemes(this.root).includes(name)) return missing;
    const path = parts.join("/");
    if (path === STYLES) return this.answer(this.prepare(name).styles, "text/css; charset=utf-8");
    const type = TYPES[extname(path)];
    // The list of the files is what allows one: an address cannot lead anywhere else.
    const folder = themeFolder(this.root, name);
    if (!type || !assetsOf(folder).includes(path)) return missing;
    return this.answer(new Uint8Array(readFileSync(join(folder, path))), type);
  };

  private answer(body: BodyInit, type: string): Response {
    return new Response(body, {
      headers: {
        "content-type": type,
        "cache-control": this.isDevelopment ? "no-store" : "public, max-age=31536000, immutable",
      },
    });
  }

  /** Put the styles of a theme in one file, and name its version. */
  private prepare(name: string): PreparedTheme {
    const known = this.#prepared.get(name);
    if (known && !this.isDevelopment) return known;
    const folder = themeFolder(this.root, name);
    const styles = readStyles(folder, join(folder, STYLES));
    const hash = createHash("sha256").update(styles);
    for (const path of assetsOf(folder)) hash.update(readFileSync(join(folder, path)));
    const prepared = { styles, version: hash.digest("hex").slice(0, 12) };
    this.#prepared.set(name, prepared);
    return prepared;
  }
}

/** @param folder A theme. @returns The paths of its fonts and pictures, with slashes. */
function assetsOf(folder: string): string[] {
  const assets = join(folder, ASSETS);
  if (!existsSync(assets)) return [];
  return readdirSync(assets, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => relative(folder, join(entry.parentPath, entry.name)).split(sep).join("/"))
    .sort();
}

/**
 * Read a style sheet with those it imports.
 *
 * @param folder The theme, which every address becomes relative to.
 * @param file The style sheet.
 * @returns The styles, in one text.
 * @throws If a file does not exist.
 */
function readStyles(folder: string, file: string): string {
  const from = dirname(file);
  return readFileSync(file, "utf8")
    .replaceAll(ADDRESS, (_all, path: string) => {
      const address = relative(folder, join(from, path)).split(sep).join("/");
      return `url("${address}")`;
    })
    .replaceAll(IMPORT, (_all, path: string) => readStyles(folder, join(from, path)));
}
