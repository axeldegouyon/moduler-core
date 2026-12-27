import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import type { MedusaContainer } from "@medusajs/framework/types";
import { MedusaError } from "@medusajs/framework/utils";
import {
  editedLocales,
  onlyKind,
  type StoreFile,
  type StoreFileKind,
  storeFileSchema,
} from "@modulerjs/config";
import { getRuntime } from "../../runtime";
import { Pages } from "../pages/pages";
import { setupStore } from "../store/setup";
import { CatalogImport, type Count } from "./catalog-import";
import { CatalogPictures } from "./catalog-pictures";
import { CustomersImport } from "./customers-import";
import { PagesImport } from "./pages-import";

/** What an import did. */
export interface ImportReport {
  products: Count;
  pages: Count;
  customers: Count;
  /** What was left as it is, and why, one line each. */
  leftOut: string[];
}

/**
 * Add products, pages and customers to the store, or update them. Products are matched by handle
 * and variants by SKU, pages by address or use, customers by email. What the file does not name
 * stays as it is.
 *
 * @param container Medusa's container.
 * @param input The content of the file.
 * @param folder Where the pictures that it names are.
 * @returns What was done.
 * @throws {MedusaError} If the content is not valid, or a picture cannot be read. The message lists
 *   each problem. What was done before stays, and importing again goes on from there.
 */
export async function importStore(
  container: MedusaContainer,
  input: unknown,
  folder: string = process.cwd(),
): Promise<ImportReport> {
  const file = parse(input);
  const targets = await setupStore(container);
  const runtime = await getRuntime(container);
  const { config, storefrontCache, pageStore, mediaLibrary, mediaStore } = runtime;
  const pagesImport = new PagesImport({
    pages: new Pages({
      store: pageStore,
      media: mediaLibrary,
      redirects: runtime.redirectStore,
      // Once for all of them, at the end.
      storefrontCache: { expirePages: () => Promise.resolve() },
      config,
    }),
    store: pageStore,
    library: mediaLibrary,
    media: mediaStore,
    locales: editedLocales(config),
    folder,
  });
  // First, because it only reads: a file that names a wrong language then changes nothing.
  pagesImport.check(file);
  const report: ImportReport = {
    products: { created: 0, updated: 0 },
    pages: { created: 0, updated: 0 },
    customers: { created: 0, updated: 0 },
    leftOut: [],
  };
  if (file.products.length + file.categories.length > 0) {
    report.products = await new CatalogImport(
      container,
      {
        ...targets,
        locales: editedLocales(config),
        defaultLocale: config.defaultLocale,
        noticeDays: config.subscriptions.noticeDays,
      },
      new CatalogPictures(container, folder),
    ).run(file);
    // A script ends before the events of its changes are handled.
    await storefrontCache.expireCatalog();
  }
  report.pages = await pagesImport.run(file, report.leftOut);
  if (report.pages.created + report.pages.updated > 0) await storefrontCache.expirePages();
  report.customers = await new CustomersImport({
    container,
    eventStore: runtime.eventStore,
    marketing: runtime.marketing,
    signingSecret: process.env.MODULER_SIGNING_SECRET!,
    defaultLocale: config.defaultLocale,
  }).run(file.customers, report.leftOut);
  return report;
}

/**
 * Import a file, with the pictures next to it, and tell in the log what was done.
 *
 * @param container Medusa's container.
 * @param path The path of the JSON file.
 * @param kind What to take of it; everything by default.
 * @returns What was done.
 * @throws If the file cannot be read, its content is not valid, or it holds nothing of this kind.
 */
export async function importStoreFile(
  container: MedusaContainer,
  path: string,
  kind?: StoreFileKind,
): Promise<ImportReport> {
  const file = resolve(path);
  const everything: unknown = JSON.parse(await readFile(file, "utf8"));
  const content = kind && isObject(everything) ? onlyKind(everything, kind) : everything;
  if (kind && isObject(content) && !hasItems(content)) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, `The file holds no ${kind}`);
  }
  const report = await importStore(container, content, dirname(file));
  const { logger } = await getRuntime(container);
  for (const kind of ["products", "pages", "customers"] as const) {
    const { created, updated } = report[kind];
    if (created + updated > 0) logger.info(`${kind}: ${created} created, ${updated} updated`);
  }
  for (const line of report.leftOut) logger.warn(line);
  return report;
}

/** @param value What a file says. @returns Whether it can have lists. */
const isObject = (value: unknown): value is object => typeof value === "object" && value !== null;

/** @param content The content of a file. @returns Whether one of its lists has something. */
const hasItems = (content: object): boolean =>
  Object.values(content).some((list) => isObject(list) && Object.keys(list).length > 0);

/** @param input A content. @returns It, once checked. @throws {MedusaError} If it is not valid. */
function parse(input: unknown): StoreFile {
  const parsed = storeFileSchema.safeParse(input);
  if (parsed.success) return parsed.data;
  const problems = parsed.error.issues.map(
    ({ path, message }) => `  - ${path.join(".")}: ${message}`,
  );
  throw new MedusaError(
    MedusaError.Types.INVALID_DATA,
    `The file is not valid:\n${problems.join("\n")}`,
  );
}
