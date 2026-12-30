import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import {
  STORE_FILE_TYPES,
  type StoreFile,
  storeFileSchema,
  type StoreFileType,
} from "../platform/store-file.js";
import { OperatorsTransfer } from "../accounts/index.js";
import { CatalogImport, type Count } from "../catalog/index.js";
import { CustomersImport } from "../customers/index.js";
import type { Features, Platform } from "../features.js";
import { PagesImport } from "../pages/index.js";
import { invalid } from "../platform/errors.js";
import { readPicture } from "./pictures.js";

/** What a file brought to the store. */
export interface ImportReport {
  type: StoreFileType;
  /** By kind of record. */
  done: Partial<Record<"categories" | "products" | "pages" | "customers" | "operators", Count>>;
  /** One line per thing that could not come. */
  leftOut: string[];
}

/** What to import. */
export interface ImportSource {
  /** What the file holds. */
  input: unknown;
  /** Where its pictures are; the folder of the process by default. */
  folder?: string;
  /** What it must hold, when someone said it. */
  type?: StoreFileType;
}

/** A file to import. */
export interface StoreFilePath {
  path: string;
  type?: StoreFileType;
}

/**
 * Bring the content of files into the store.
 *
 * @param store The store that is open.
 * @param sources What to import, in any order.
 * @returns What each one did.
 * @throws {StoreError} If one is not valid: nothing is then imported.
 */
export async function importStore(
  store: { platform: Platform; readonly features: Features },
  sources: readonly ImportSource[],
): Promise<ImportReport[]> {
  // The categories come before their products, and both before the pages that show them.
  const contents = sources
    .map(({ input, folder = process.cwd(), type }) => ({ file: parse(input, type), folder }))
    .sort((a, b) => rankOf(a.file) - rankOf(b.file));
  const { platform, features } = store;
  const deps = { ...platform, ...features };
  const pagesOf = (folder: string) => new PagesImport(deps, (path) => readPicture(folder, path));
  for (const { file, folder } of contents) if (file.type === "page") pagesOf(folder).check(file);
  const reports: ImportReport[] = [];
  for (const { file, folder } of contents) {
    const report: ImportReport = { type: file.type, done: {}, leftOut: [] };
    reports.push(report);
    const read = (path: string) => readPicture(folder, path);
    if (file.type === "product" || file.type === "category") {
      const catalog = new CatalogImport(deps, read, report.leftOut);
      if (file.type === "product") report.done.products = await catalog.products(file);
      else report.done.categories = await catalog.categories(file.categories);
    } else if (file.type === "page") {
      report.done.pages = await pagesOf(folder).run(file, report.leftOut);
    } else {
      report.done.operators = await new OperatorsTransfer(deps).import(
        file.operators,
        report.leftOut,
      );
      report.done.customers = await new CustomersImport(deps).run(file.customers, report.leftOut);
    }
  }
  return reports;
}

/**
 * Bring files into the store.
 *
 * @param store The store that is open.
 * @param files The files, in any order.
 * @returns What each one did.
 */
export async function importStoreFiles(
  store: { platform: Platform; readonly features: Features },
  files: readonly StoreFilePath[],
): Promise<ImportReport[]> {
  const sources = await Promise.all(
    files.map(async ({ path, type }) => {
      const input: unknown = JSON.parse(await readFile(resolve(path), "utf8"));
      return { input, folder: dirname(resolve(path)), type };
    }),
  );
  return importStore(store, sources);
}

/** @param file A file. @returns Its turn. */
const rankOf = ({ type }: StoreFile): number => STORE_FILE_TYPES.indexOf(type);

/** @param input What a file holds. @param type What it must hold. @returns It, once checked. */
function parse(input: unknown, type?: StoreFileType): StoreFile {
  const given = (input as { type?: unknown } | null)?.type;
  if (!(STORE_FILE_TYPES as readonly unknown[]).includes(given)) {
    const names = STORE_FILE_TYPES.map((name) => `"${name}"`).join(", ");
    throw invalid(`The file must say what it holds, with the key "type": ${names}`);
  }
  if (type && given !== type) {
    throw invalid(`The file holds the type "${String(given)}", not "${type}"`);
  }
  const parsed = storeFileSchema.safeParse(input);
  if (parsed.success) return parsed.data;
  const problems = parsed.error.issues.map(
    ({ path, message }) => `  - ${path.join(".")}: ${message}`,
  );
  throw invalid(`The file of the type "${String(given)}" is not valid:\n${problems.join("\n")}`);
}
