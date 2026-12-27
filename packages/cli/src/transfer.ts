import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { CommandError } from "./env-file.js";
import type { Runner } from "./runner.js";
import type { Stack } from "./stack.js";

/** Where the products, the pages and the customers go to, or come from. */
type Containers = Pick<Stack, "importFile" | "exportFile">;

/** Moves products, pages and customers between a store and a file, with the pictures next to it. */
export class Transfer {
  /**
   * @param root The folder of the store.
   * @param runner Runs npm and tar.
   * @param containers The store that runs on this server; null on the computer of a developer.
   * @param log Tells the operator what happens.
   */
  constructor(
    private readonly root: string,
    private readonly runner: Runner,
    private readonly containers: Containers | null,
    private readonly log: (line: string) => void,
  ) {}

  /**
   * Add what a file holds to the store, or update it.
   *
   * @param path The file.
   * @throws {CommandError} If it is not a file of this kind, or the store refuses it.
   */
  async import(path: string): Promise<void> {
    const file = this.#fileOf(path);
    if (!existsSync(file)) throw new CommandError(`There is no file ${path}.`);
    const pictures = picturesOf(file);
    if (!this.containers) return this.#runHere("import", file);
    await this.#withArchive(async (archive) => {
      const folder = dirname(file);
      // The store names those that are missing.
      const known = pictures.filter((picture) => existsSync(join(folder, picture)));
      const names = [basename(file), ...known];
      await this.runner.run(["tar", "-c", "-f", archive, "-C", folder, "--", ...names]);
      await this.containers!.importFile(archive, basename(file));
    });
  }

  /**
   * Write what the store holds to a new file.
   *
   * @param path The file.
   * @throws {CommandError} If it exists already, or cannot be written.
   */
  async export(path: string): Promise<void> {
    const file = this.#fileOf(path);
    if (existsSync(file)) throw new CommandError(`${path} exists already: give another name.`);
    mkdirSync(dirname(file), { recursive: true });
    if (this.containers) {
      await this.#withArchive(async (archive) => {
        await this.containers!.exportFile(archive, basename(file));
        const options = ["--no-same-owner", "-C", dirname(file)];
        await this.runner.run(["tar", "-x", "-f", archive, ...options]);
      });
    } else await this.#runHere("export", file);
    this.log(`${path} is written. It can hold the names and the addresses of your customers.`);
  }

  /** @param path What the operator typed. @returns The file. @throws {CommandError} If it is not JSON. */
  #fileOf(path: string): string {
    if (!path.endsWith(".json")) throw new CommandError("Give the name of a .json file.");
    return resolve(this.root, path);
  }

  /** Run a script of the backend that is installed in this folder. */
  async #runHere(script: "import" | "export", file: string): Promise<void> {
    await this.runner.run(["npm", "run", "--silent", script, "-w", "backend", "--", file]);
  }

  /** @param work Works with an archive, which only the operator can read, and which goes after. */
  async #withArchive(work: (archive: string) => Promise<void>): Promise<void> {
    const parent = join(this.root, ".store");
    mkdirSync(parent, { recursive: true, mode: 0o700 });
    const folder = mkdtempSync(join(parent, "data-"));
    try {
      await work(join(folder, "data.tar"));
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  }
}

/** @param file A file of a store. @returns The paths of its pictures, from its folder. */
function picturesOf(file: string): string[] {
  let data: { products?: { images?: unknown }[]; pictures?: { file?: unknown }[] };
  try {
    data = JSON.parse(readFileSync(file, "utf8")) as typeof data;
  } catch {
    throw new CommandError(`${basename(file)} is not a valid JSON file.`);
  }
  const paths = [
    ...listOfRows(data?.products).flatMap(({ images }) => listOfRows(images)),
    ...listOfRows(data?.pictures).map((picture) => picture.file),
  ];
  const isInside = (path: unknown): path is string =>
    typeof path === "string" && !URL.canParse(path) && !path.split("/").includes("..");
  return [...new Set(paths.filter(isInside))];
}

/** @param value What a file says, which nothing checked yet. @returns It, or an empty list. */
function listOfRows(value: unknown): Record<string, unknown>[] {
  return Array.isArray(value) ? (value as Record<string, unknown>[]) : [];
}
