import { mkdir, writeFile } from "node:fs/promises";
import { basename, dirname, resolve } from "node:path";
import type { MedusaContainer } from "@medusajs/framework/types";
import {
  type StoreFile,
  type StoreFileInput,
  type StoreFileType,
  storeFileSchema,
} from "@moduler/config";
import { getRuntime, type Runtime } from "../../runtime";
import { CatalogExport } from "./catalog-export";
import { exportCustomers } from "./customers-export";
import { OperatorsTransfer } from "./operators";
import { exportPages } from "./pages-export";
import { PictureFiles } from "./picture-files";

/** What an export wrote. */
export interface ExportReport {
  type: StoreFileType;
  /** How many are in the file, by list. */
  written: Record<string, number>;
  /** What is not in the file, and why, one line each. */
  leftOut: string[];
}

/** The lists of the files, and what an operator recognizes in their items. */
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
 * Write the products, the categories, the pages or the accounts of the store to a file, with the
 * pictures in a folder next to it.
 *
 * @param container Medusa's container.
 * @param file The path of the JSON file, which must not exist, and what it holds.
 * @returns What was written.
 * @throws If the file cannot be written.
 */
export async function exportStoreFile(
  container: MedusaContainer,
  file: { path: string; type: StoreFileType },
): Promise<ExportReport> {
  const { type } = file;
  const target = resolve(file.path);
  const runtime = await getRuntime(container);
  const { S3_BUCKET, S3_FILE_URL } = process.env;
  const pictures = new PictureFiles(
    container,
    dirname(target),
    `${basename(target, ".json").replace(/[^\w-]+/g, "-")}-pictures`,
    S3_BUCKET ? S3_FILE_URL : undefined,
  );
  const leftOut: string[] = [];
  const content = keepValid(await read(container, { type, runtime, pictures, leftOut }), leftOut);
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
  runtime: Runtime;
  pictures: PictureFiles;
  /** Receives what cannot be given, and why. */
  leftOut: string[];
}

/** @returns What the store has of a type, as a file writes it. */
async function read(
  container: MedusaContainer,
  { type, runtime, pictures, leftOut }: Reading,
): Promise<StoreFileInput> {
  if (type === "account") {
    const operators = new OperatorsTransfer({ container, store: runtime.accountStore });
    const customers = await exportCustomers(container);
    return { type, customers, operators: await operators.export(leftOut) };
  }
  if (type === "page") {
    const { pageStore: store, mediaStore: media } = runtime;
    return exportPages({ store, media, pictures }, leftOut);
  }
  const catalog = new CatalogExport({ container, supply: runtime.supply, pictures }, leftOut);
  return type === "product" ? catalog.products() : catalog.categories();
}

/**
 * Leave out what an import would refuse, such as a product without a price: one of them would
 * otherwise make the whole file useless.
 *
 * @param input What the store has.
 * @param leftOut Receives what was left out, and why.
 * @returns A file that can be imported.
 * @throws If something else than an item is not valid.
 */
export function keepValid<Input extends StoreFileInput>(
  input: Input,
  leftOut: string[],
): Extract<StoreFile, { type: Input["type"] }> {
  const file: Record<string, unknown> = { ...input };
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

/** @param value What names an item; the texts of a page. @returns It, to show an operator. */
function nameOf(value: unknown): string {
  if (typeof value !== "object" || value === null) return String(value);
  const [text] = Object.values(value as Record<string, { path?: string }>);
  return text?.path ?? "a page without a text";
}
