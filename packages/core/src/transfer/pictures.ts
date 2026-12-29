import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { basename, extname, join, resolve, sep } from "node:path";
import { invalid } from "../platform/errors.js";
import type { FileStore } from "../platform/files.js";

/**
 * Read a picture that a file of the store names.
 *
 * @param folder The folder of the file.
 * @param path The path of the picture, from this folder.
 * @returns What it holds.
 * @throws {StoreError} If it is not there, or out of the folder.
 */
export async function readPicture(folder: string, path: string): Promise<Buffer> {
  const root = resolve(folder);
  const target = resolve(root, path);
  try {
    if (!target.startsWith(root + sep)) throw new Error("outside of the folder");
    return await readFile(target);
  } catch {
    throw invalid(`The picture ${path} is not next to the file`);
  }
}

/** Copies the pictures of the store next to the file that names them. */
export class PictureFiles {
  /** The names of those that could not be read. */
  readonly missing: string[] = [];

  /**
   * @param files Where the pictures are.
   * @param root The folder of the file.
   * @param folder The name of the folder of the pictures, inside it.
   */
  constructor(
    private readonly files: FileStore,
    private readonly root: string,
    private readonly folder: string,
  ) {}

  /**
   * Copy a picture.
   *
   * @param picture Where it is; without a key, another site shows it.
   * @returns Its path from the file, or its address. Null when it could not be read.
   */
  async copy({
    file_key,
    url,
    name,
  }: {
    file_key: string | null;
    url: string;
    name: string;
  }): Promise<string | null> {
    if (!file_key) return url;
    let content: Buffer;
    try {
      content = await this.files.read(file_key);
    } catch {
      this.missing.push(name);
      return null;
    }
    const digest = createHash("sha256").update(content).digest("hex").slice(0, 12);
    // Without what an earlier export added to its name.
    const words = basename(name, extname(name))
      .replace(/-[0-9a-f]{12}$/, "")
      .replace(/[^\w-]+/g, "-")
      .slice(0, 40);
    const path = `${this.folder}/${words}-${digest}${extname(file_key)}`;
    await mkdir(join(this.root, this.folder), { recursive: true });
    await writeFile(join(this.root, path), content);
    return path;
  }
}
