import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import type { MedusaContainer } from "@medusajs/framework/types";
import { MedusaError } from "@medusajs/framework/utils";
import {
  editedLocales,
  STORE_FILE_TYPES,
  type StoreFile,
  storeFileSchema,
  type StoreFileType,
} from "@moduler/config";
import { getRuntime, type Runtime } from "../../runtime";
import { Pages } from "../pages/pages";
import { setupStore, type StoreTargets } from "../store/setup";
import { CatalogImport, type Count } from "./catalog-import";
import { CatalogPictures } from "./catalog-pictures";
import { CustomersImport } from "./customers-import";
import { OperatorsTransfer } from "./operators";
import { PagesImport } from "./pages-import";

/** What the import of one content did. */
export interface ImportReport {
  type: StoreFileType;
  /** How many were created and updated, by list. */
  done: Partial<Record<"categories" | "products" | "pages" | "customers" | "operators", Count>>;
  /** What was left as it is, and why, one line each. */
  leftOut: string[];
}

/** A content to import. */
export interface ImportSource {
  /** What the file holds. */
  input: unknown;
  /** Where the pictures that it names are. */
  folder?: string;
  /** What it must hold; anything by default. */
  type?: StoreFileType;
}

/** A file to import or to write. */
export interface StoreFilePath {
  path: string;
  type?: StoreFileType;
}

/**
 * Add products, categories, pages or accounts to the store, or update them. Products and
 * categories are matched by handle and variants by SKU, pages by address or use, people by email.
 * What a content does not name stays as it is.
 *
 * @param container Medusa's container.
 * @param sources The contents, in any order: the categories come first, because products name them.
 * @returns What was done for each one, in the order of the import.
 * @throws {MedusaError} If one of them is not valid; then nothing changed, and the message lists
 *   each problem. Or if a picture cannot be read: what was done before stays, and importing again
 *   goes on from there.
 */
export async function importStore(
  container: MedusaContainer,
  sources: readonly ImportSource[],
): Promise<ImportReport[]> {
  const contents = sources
    .map(({ input, folder = process.cwd(), type }) => ({ file: parse(input, type), folder }))
    .sort((a, b) => rankOf(a.file) - rankOf(b.file));
  const targets = await setupStore(container);
  const runtime = await getRuntime(container);
  // First, because it only reads: a file that names a wrong language then changes nothing.
  for (const { file, folder } of contents) {
    if (file.type === "page") pagesImport(runtime, folder).check(file);
  }
  const reports: ImportReport[] = [];
  for (const { file, folder } of contents) {
    const report: ImportReport = { type: file.type, done: {}, leftOut: [] };
    reports.push(report);
    await importOne(container, { file, folder, targets, runtime, report });
  }
  return reports;
}

/**
 * Import files, with the pictures next to each one.
 *
 * @param container Medusa's container.
 * @param files The JSON files, with the type of content that each one must have.
 * @returns What was done for each one, in the order of the import.
 * @throws If a file cannot be read, or its content is not valid.
 */
export async function importStoreFiles(
  container: MedusaContainer,
  files: readonly StoreFilePath[],
): Promise<ImportReport[]> {
  const sources = await Promise.all(
    files.map(async ({ path, type }) => {
      const input: unknown = JSON.parse(await readFile(resolve(path), "utf8"));
      return { input, folder: dirname(resolve(path)), type };
    }),
  );
  return importStore(container, sources);
}

interface ImportWork {
  file: StoreFile;
  folder: string;
  targets: StoreTargets;
  runtime: Runtime;
  /** Receives what is done. */
  report: ImportReport;
}

/** Import one content that is valid. */
async function importOne(
  container: MedusaContainer,
  { file, folder, targets, runtime, report }: ImportWork,
): Promise<void> {
  const { config, storefrontCache } = runtime;
  const { done, leftOut } = report;
  if (file.type === "product" || file.type === "category") {
    const catalog = new CatalogImport(
      container,
      {
        ...targets,
        locales: editedLocales(config),
        defaultLocale: config.defaultLocale,
        noticeDays: config.subscriptions.noticeDays,
      },
      new CatalogPictures(container, folder),
      runtime.addresses,
      leftOut,
    );
    if (file.type === "product") done.products = await catalog.products(file);
    else done.categories = await catalog.categories(file.categories);
    // A script ends before the events of its changes are handled.
    await storefrontCache.expireCatalog();
  } else if (file.type === "page") {
    done.pages = await pagesImport(runtime, folder).run(file, leftOut);
    await storefrontCache.expirePages();
  } else {
    done.customers = await new CustomersImport({
      container,
      eventStore: runtime.eventStore,
      marketing: runtime.marketing,
      signingSecret: process.env.MODULER_SIGNING_SECRET!,
      defaultLocale: config.defaultLocale,
    }).run(file.customers, leftOut);
    const operators = new OperatorsTransfer({ container, store: runtime.accountStore });
    done.operators = await operators.import(file.operators, leftOut);
  }
}

/** @param runtime The services. @param folder Where the pictures are. @returns What loads pages. */
function pagesImport(runtime: Runtime, folder: string): PagesImport {
  const { config, pageStore, mediaLibrary, mediaStore, redirectStore } = runtime;
  return new PagesImport({
    pages: new Pages({
      store: pageStore,
      media: mediaLibrary,
      redirects: redirectStore,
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
}

/** @param file A content. @returns Its place in an import. */
const rankOf = ({ type }: StoreFile): number => STORE_FILE_TYPES.indexOf(type);

/**
 * Check a content.
 *
 * @param input What a file holds.
 * @param type What it must hold; anything by default.
 * @returns It.
 * @throws {MedusaError} If it is not valid, or of another type.
 */
function parse(input: unknown, type?: StoreFileType): StoreFile {
  const refuse = (message: string) => new MedusaError(MedusaError.Types.INVALID_DATA, message);
  const given = (input as { type?: unknown } | null)?.type;
  if (!(STORE_FILE_TYPES as readonly unknown[]).includes(given)) {
    const names = STORE_FILE_TYPES.map((name) => `"${name}"`).join(", ");
    throw refuse(`The file must say what it holds, with the key "type": ${names}`);
  }
  if (type && given !== type) {
    throw refuse(`The file holds the type "${String(given)}", not "${type}"`);
  }
  const parsed = storeFileSchema.safeParse(input);
  if (parsed.success) return parsed.data;
  const problems = parsed.error.issues.map(
    ({ path, message }) => `  - ${path.join(".")}: ${message}`,
  );
  throw refuse(`The file of the type "${String(given)}" is not valid:\n${problems.join("\n")}`);
}
