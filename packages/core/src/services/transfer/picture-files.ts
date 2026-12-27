import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { basename, extname, join, resolve, sep } from "node:path";
import type { MedusaContainer } from "@medusajs/framework/types";
import { MedusaError, Modules } from "@medusajs/framework/utils";

/** The pictures that a file can name, by the end of their name. */
export const PICTURE_TYPES: Readonly<Record<string, string>> = {
  ".avif": "image/avif",
  ".gif": "image/gif",
  ".jpeg": "image/jpeg",
  ".jpg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
};
/** Where the storefront shows the files that this server keeps. */
const LOCAL_FILES = "/static/";

/**
 * Read a picture that a file names.
 *
 * @param folder The folder of the file.
 * @param path The path of the picture, from there.
 * @returns Its content.
 * @throws {MedusaError} If it is missing or outside of the folder.
 */
export async function readPicture(folder: string, path: string): Promise<Buffer> {
  const root = resolve(folder);
  const target = resolve(root, path);
  try {
    if (!target.startsWith(root + sep)) throw new Error("outside of the folder");
    return await readFile(target);
  } catch {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      `The picture ${path} is not next to the file`,
    );
  }
}

/** Copies the pictures of the store next to the file that is written. */
export class PictureFiles {
  /** The pictures that could not be read. */
  readonly missing: string[] = [];

  /**
   * @param container Medusa's container, whose file storage has the pictures.
   * @param root The folder of the file.
   * @param folder The folder of the pictures, inside it.
   * @param bucketUrl The start of the addresses of the pictures in a bucket, if there is one.
   */
  constructor(
    private readonly container: MedusaContainer,
    private readonly root: string,
    private readonly folder: string,
    private readonly bucketUrl: string | undefined,
  ) {}

  /**
   * Copy a picture of a product.
   *
   * @param url Its address.
   * @returns Its path from the file, or its address when it is not a file of the store.
   */
  async fromUrl(url: string): Promise<string> {
    const { pathname } = new URL(url, "http://localhost");
    const isBucket = Boolean(this.bucketUrl) && url.startsWith(this.bucketUrl!);
    if (!isBucket && !pathname.startsWith(LOCAL_FILES)) return url;
    const name = decodeURIComponent(basename(pathname));
    const read = isBucket
      ? () => download(url)
      : () => this.stored(decodeURIComponent(pathname.slice(LOCAL_FILES.length)));
    return (await this.copy(name, read)) ?? url;
  }

  /**
   * Copy a picture of the media library.
   *
   * @param key Its name in the file storage.
   * @returns Its path from the file, or null when it cannot be read.
   */
  fromStorage(key: string): Promise<string | null> {
    return this.copy(basename(key), () => this.stored(key));
  }

  /** Write a picture under a name that says what it is, and that is the same at each export. */
  private async copy(name: string, read: () => Promise<Buffer>): Promise<string | null> {
    const type = extname(name).toLowerCase();
    if (!PICTURE_TYPES[type]) return null;
    let content: Buffer;
    try {
      content = await read();
    } catch {
      this.missing.push(name);
      return null;
    }
    const digest = createHash("sha256").update(content).digest("hex").slice(0, 12);
    // Without what the storage, or an earlier export, added to its name.
    const words = basename(name, extname(name))
      .replace(/^\d{10,}-/, "")
      .replace(/-[0-9a-f]{12}$/, "")
      .replace(/[^\w-]+/g, "-")
      .slice(0, 40);
    const path = `${this.folder}/${words}-${digest}${type}`;
    await mkdir(join(this.root, this.folder), { recursive: true });
    await writeFile(join(this.root, path), content);
    return path;
  }

  /** @param key A file of the storage. @returns Its content. */
  private stored(key: string): Promise<Buffer> {
    return this.container.resolve(Modules.FILE).getAsBuffer(key);
  }
}

/** @param url The address of a file of the bucket. @returns Its content. */
async function download(url: string): Promise<Buffer> {
  const response = await fetch(url, { signal: AbortSignal.timeout(30_000) });
  if (!response.ok) throw new Error(`The bucket answered ${response.status}`);
  return Buffer.from(await response.arrayBuffer());
}
