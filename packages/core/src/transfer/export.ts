import { mkdir, writeFile } from "node:fs/promises";
import { basename, dirname, resolve } from "node:path";
import {
  type StoreFile,
  type StoreFileInput,
  storeFileSchema,
  type StoreFileType,
} from "../platform/store-file.js";
import { OperatorsTransfer } from "../accounts/index.js";
import { CatalogExport } from "../catalog/index.js";
import { exportCustomers } from "../customers/index.js";
import type { Features, Platform } from "../features.js";
import { exportPages } from "../pages/index.js";
import { PictureFiles } from "./pictures.js";

/** What was written. */
export interface ExportReport {
  type: StoreFileType;
  /** The number of records, by list. */
  written: Record<string, number>;
  /** One line per thing that the file does not hold. */
  leftOut: string[];
}

/** The lists of a file, and what names one of their records. */
const NAMES = {
  attributes: "key",
  categories: "handle",
  products: "handle",
  pictures: "file",
  pages: "texts",
  customers: "email",
  operators: "email",
} as const;

/**
 * Write a part of the store in a file that an import reads.
 *
 * @param store The store that is open.
 * @param file Where to write, and what. A file that is already there is never replaced.
 * @returns What was written.
 */
export async function exportStoreFile(
  store: { platform: Platform; readonly features: Features },
  file: { path: string; type: StoreFileType },
): Promise<ExportReport> {
  const { type } = file;
  const target = resolve(file.path);
  const pictures = new PictureFiles(
    store.platform.files,
    dirname(target),
    `${basename(target, ".json").replace(/[^\w-]+/g, "-")}-pictures`,
  );
  const leftOut: string[] = [];
  const content = keepValid(await read(store, { type, pictures, leftOut }), leftOut);
  leftOut.push(...pictures.missing.map((name) => `The picture ${name} could not be read`));
  await mkdir(dirname(target), { recursive: true });
  // It can hold the names and the addresses of people, so only its owner may read it.
  await writeFile(target, `${JSON.stringify(content, null, 2)}\n`, { flag: "wx", mode: 0o600 });
  const lists = Object.entries(content).filter(([name]) => name in NAMES);
  const written = Object.fromEntries(
    lists.map(([name, list]) => [name, (list as unknown[]).length]),
  );
  return { type, written, leftOut };
}

interface Reading {
  type: StoreFileType;
  pictures: PictureFiles;
  /** Receives one line per thing that the file cannot hold. */
  leftOut: string[];
}

/** @param store The store. @param reading What to read. @returns What the file holds. */
async function read(
  { platform, features }: { platform: Platform; readonly features: Features },
  { type, pictures, leftOut }: Reading,
): Promise<StoreFileInput> {
  if (type === "page") return exportPages({ ...platform, ...features, pictures }, leftOut);
  if (type === "account") {
    return {
      type,
      customers: await exportCustomers(platform.db),
      operators: await new OperatorsTransfer({ ...platform, ...features }).export(leftOut),
    };
  }
  const catalog = new CatalogExport({ ...platform, ...features, pictures }, leftOut);
  return type === "product" ? catalog.products() : catalog.categories();
}

/**
 * Take out what an import would refuse, such as a product without a SKU.
 *
 * @param input What was read.
 * @param leftOut Receives one line per record taken out, with the reason.
 * @returns What is left, which an import accepts.
 */
export function keepValid<Input extends StoreFileInput>(
  input: Input,
  leftOut: string[],
): Extract<StoreFile, { type: Input["type"] }> {
  const file: Record<string, unknown> = { ...input };
  // Taking a record out can make another one wrong: a bundle without one of its parts.
  for (;;) {
    const parsed = storeFileSchema.safeParse(file);
    if (parsed.success) return parsed.data as Extract<StoreFile, { type: Input["type"] }>;
    const refused = new Map<string, string>();
    for (const { path, message } of parsed.error.issues) {
      const [list, index, ...rest] = path;
      if (!(String(list) in NAMES) || typeof index !== "number") throw parsed.error;
      const key = `${String(list)} ${index}`;
      if (!refused.has(key)) refused.set(key, `${rest.join(".")} ${message}`.trim());
    }
    for (const list of Object.keys(NAMES) as (keyof typeof NAMES)[]) {
      const items = (file[list] ?? []) as Record<string, unknown>[];
      items.forEach((item, index) => {
        const reason = refused.get(`${list} ${index}`);
        if (reason) leftOut.push(`Left out of ${list}: ${nameOf(item[NAMES[list]])} (${reason})`);
      });
      if (list in file) file[list] = items.filter((_, index) => !refused.has(`${list} ${index}`));
    }
  }
}

/** @param value What names a record: its handle, or the texts of a page. @returns A name for people. */
function nameOf(value: unknown): string {
  if (typeof value !== "object" || value === null) return String(value);
  const [text] = Object.values(value as Record<string, { path?: string }>);
  return text?.path ?? "a page without a text";
}
