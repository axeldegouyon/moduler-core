import { mkdir, writeFile } from "node:fs/promises";
import { basename, dirname, resolve } from "node:path";
import type { MedusaContainer } from "@medusajs/framework/types";
import {
  type StoreFile,
  type StoreFileInput,
  type StoreFileKind,
  storeFileSchema,
} from "@modulerjs/config";
import { getRuntime } from "../../runtime";
import { exportCatalog } from "./catalog-export";
import { exportCustomers } from "./customers-export";
import { exportPages } from "./pages-export";
import { PictureFiles } from "./picture-files";

/** What an export wrote. */
export interface ExportReport {
  /** The counts of what is in the file, by kind. */
  written: Record<"products" | "pages" | "customers", number>;
  /** What is not in the file, and why, one line each. */
  leftOut: string[];
}

/** The lists of a file, and what an operator recognizes in their items. */
const NAMES = {
  attributes: "key",
  categories: "handle",
  products: "handle",
  pictures: "file",
  pages: "texts",
  customers: "email",
} as const;

/**
 * Write the products, the pages and the customers of the store to a file, with the pictures in a
 * folder next to it.
 *
 * @param container Medusa's container.
 * @param path The path of the JSON file, which must not exist.
 * @param kind What to write; everything by default.
 * @returns What was written.
 * @throws If the file cannot be written.
 */
export async function exportStoreFile(
  container: MedusaContainer,
  path: string,
  kind?: StoreFileKind,
): Promise<ExportReport> {
  const target = resolve(path);
  const runtime = await getRuntime(container);
  const { S3_BUCKET, S3_FILE_URL } = process.env;
  const pictures = new PictureFiles(
    container,
    dirname(target),
    `${basename(target, ".json").replace(/[^\w-]+/g, "-")}-pictures`,
    S3_BUCKET ? S3_FILE_URL : undefined,
  );
  const leftOut: string[] = [];
  const isWanted = (one: StoreFileKind) => !kind || kind === one;
  const media = { store: runtime.pageStore, media: runtime.mediaStore, pictures };
  const content = keepValid(
    {
      ...(isWanted("product") &&
        (await exportCatalog({ container, supply: runtime.supply, pictures }, leftOut))),
      ...(isWanted("page") && (await exportPages(media, leftOut))),
      ...(isWanted("customer") && { customers: await exportCustomers(container) }),
    },
    leftOut,
  );
  leftOut.push(...pictures.missing.map((name) => `The picture ${name} could not be read`));
  await mkdir(dirname(target), { recursive: true });
  // It holds the names and the addresses of people, so only its owner may read it.
  await writeFile(target, `${JSON.stringify(content, null, 2)}\n`, { flag: "wx", mode: 0o600 });
  const { products, pages, customers } = content;
  const written = { products: products.length, pages: pages.length, customers: customers.length };
  runtime.logger.info(
    `${products.length} products, ${pages.length} pages, ${customers.length} customers`,
  );
  for (const line of leftOut) runtime.logger.warn(line);
  return { written, leftOut };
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
export function keepValid(input: StoreFileInput, leftOut: string[]): StoreFile {
  const file = { ...input };
  for (;;) {
    const parsed = storeFileSchema.safeParse(file);
    if (parsed.success) return parsed.data;
    const refused = new Map<string, string>();
    for (const { path, message } of parsed.error.issues) {
      const [kind, index, ...rest] = path;
      if (!(String(kind) in NAMES) || typeof index !== "number") throw parsed.error;
      const key = `${String(kind)} ${index}`;
      if (!refused.has(key)) refused.set(key, `${rest.join(".")} ${message}`.trim());
    }
    for (const kind of Object.keys(NAMES) as (keyof typeof NAMES)[]) {
      const items = (file[kind] ?? []) as Record<string, unknown>[];
      const isKept = (_item: unknown, index: number) => !refused.has(`${kind} ${index}`);
      items.forEach((item, index) => {
        const reason = refused.get(`${kind} ${index}`);
        if (reason) leftOut.push(`Left out of ${kind}: ${nameOf(item[NAMES[kind]])} (${reason})`);
      });
      Object.assign(file, { [kind]: items.filter(isKept) });
    }
  }
}

/** @param value What names an item; the texts of a page. @returns It, to show an operator. */
function nameOf(value: unknown): string {
  if (typeof value !== "object" || value === null) return String(value);
  const [text] = Object.values(value as Record<string, { path?: string }>);
  return text?.path ?? "a page without a text";
}
