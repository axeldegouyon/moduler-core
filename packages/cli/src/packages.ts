import { createHash } from "node:crypto";
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join, relative, sep } from "node:path";
import { CommandError } from "./env-file.js";
import type { Runner } from "./runner.js";
import { checkSignature, type RegistryKey, type SignedPackage } from "./signature.js";

const SCOPE = "@modulerjs/";
const LIST = "moduler.json";
/** What a store has besides its applications, and the lists that say so. */
const CODE = ["modules", "themes", LIST, "package.json", "package-lock.json"] as const;
/** `theme-testkit` tests the themes, and is none. */
const NAME = /^(?:@modulerjs\/)?(theme|module)-((?!testkit$)[a-z0-9]+(?:-[a-z0-9]+)*)$/;
/** What a package only needs where it is written: npm would install it in every store. */
const FOR_AUTHORS = ["devDependencies", "scripts", "typedocOptions"] as const;

/** A theme or a module, as it was installed. */
interface Installed {
  version: string;
  /** The hash of its folder, which tells whether the store changed it. */
  integrity: string;
}
type InstalledList = Record<string, Installed>;

/** How a theme or a module is now. */
export interface PackageState {
  name: string;
  version: string;
  folder: string;
  /** `own` is a folder of the store itself, which no update touches. */
  state: "installed" | "changed" | "missing" | "own";
}

/** A theme or a module that a store has or could have. */
export interface CatalogEntry {
  name: string;
  folder: string;
  /** What npm says of it; empty for one of the store itself. */
  description: string;
  /** Null when the store does not have it. */
  version: string | null;
  /** The last version; null when npm does not know it. */
  latest: string | null;
  state: PackageState["state"] | "available";
}

/** @param text What the operator typed. @returns Whether it names a theme or a module. */
export const isPackageName = (text: string): boolean => NAME.test(text);

/** @param name A package. @returns Whether it is a theme or a module of Moduler, by its full name. */
export const isOfficial = (name: string): boolean => name.startsWith(SCOPE) && NAME.test(name);

/**
 * The themes and the modules of a store: folders of `themes/` and `modules/`, whose exact versions
 * are in `moduler.json`.
 */
export class Packages {
  /**
   * @param root The folder of the store.
   * @param runner Runs npm and tar.
   * @param log Tells the operator what happens.
   * @param keys Reads the keys of npm. With it, a package that npm did not sign is refused.
   */
  constructor(
    private readonly root: string,
    private readonly runner: Runner,
    private readonly log: (line: string) => void,
    private readonly keys?: () => Promise<RegistryKey[]>,
  ) {}

  /** @returns Every theme and module of the store, in alphabetical order. */
  list(): PackageState[] {
    const installed = this.#read(this.root);
    const known = Object.entries(installed).map(([name, { version, integrity }]): PackageState => {
      const folder = folderOf(name);
      const path = join(this.root, folder);
      const state = !existsSync(path)
        ? "missing"
        : integrityOf(path) === integrity
          ? "installed"
          : "changed";
      return { name, version, folder, state };
    });
    const listed = new Set(known.map(({ folder }) => folder));
    const own = ["modules", "themes"].flatMap((parent) =>
      foldersOf(join(this.root, parent))
        .map((name) => `${parent}/${name}`)
        .filter((folder) => !listed.has(folder))
        .map((folder): PackageState => {
          const { name = folder, version = "" } = manifestOf(join(this.root, folder));
          return { name, version, folder, state: "own" };
        }),
    );
    return [...known, ...own].sort((a, b) => a.folder.localeCompare(b.folder));
  }

  /**
   * List the themes and the modules of the store, and the official ones that it could have.
   *
   * @returns The entries, in alphabetical order.
   * @throws {CommandError} If npm does not answer.
   */
  async catalog(): Promise<CatalogEntry[]> {
    const search = ["npm", "search", "@modulerjs", "--json", "--searchlimit=250"] as const;
    const found = JSON.parse(await this.runner.run(search, { capture: true })) as {
      name: string;
      version: string;
      description?: string;
    }[];
    const official = new Map(
      found.filter(({ name }) => isOfficial(name)).map((one) => [one.name, one]),
    );
    const known = this.list().map((one): CatalogEntry => {
      const { description = "", version = null } = official.get(one.name) ?? {};
      return { ...one, description, latest: version };
    });
    const listed = new Set(known.map(({ name }) => name));
    const others = [...official.values()]
      .filter(({ name }) => !listed.has(name))
      .map(({ name, version, description = "" }): CatalogEntry => ({
        name,
        folder: folderOf(name),
        description,
        version: null,
        latest: version,
        state: "available",
      }));
    return [...known, ...others].sort((a, b) => a.folder.localeCompare(b.folder));
  }

  /** @returns What changes with any file of the themes and the modules. */
  fingerprint(): string {
    const hash = createHash("sha256");
    for (const parent of ["modules", "themes"]) {
      const folder = join(this.root, parent);
      if (existsSync(folder)) hash.update(integrityOf(folder));
    }
    return hash.digest("hex").slice(0, 12);
  }

  /**
   * Install a theme or a module.
   *
   * @param text Its name, such as `theme-linen` or `module-payment-paypal`.
   * @throws {CommandError} If it is there already, or does not go with the store.
   */
  async add(text: string): Promise<void> {
    const name = fullName(text);
    const folder = folderOf(name);
    if (existsSync(join(this.root, folder))) {
      throw new CommandError(`The store has ${folder} already: use "moduler update ${text}".`);
    }
    await this.#install(name);
  }

  /**
   * Replace a theme or a module with its last version.
   *
   * @param text Its name.
   * @throws {CommandError} If the store changed it, or the new version does not go with the store.
   */
  async update(text: string): Promise<void> {
    const name = fullName(text);
    const found = this.list().find((one) => one.name === name && one.state !== "own");
    if (!found) throw new CommandError(`The store has no ${name}: use "moduler add ${text}".`);
    if (found.state === "changed") {
      throw new CommandError(
        `${found.folder} was changed in this store, and an update would erase that. Keep your changes in a folder with another name, and put the original back.`,
      );
    }
    await this.#install(name);
  }

  /** @returns Whether this folder has other themes or modules than its commit. */
  async areAhead(): Promise<boolean> {
    const command = ["git", "status", "--porcelain", "--", ...CODE] as const;
    return (await this.runner.run(command, { capture: true })) !== "";
  }

  /** @param folder Where to copy the themes, the modules and their list. */
  save(folder: string): void {
    for (const path of CODE) copy(join(this.root, path), join(folder, path));
  }

  /** @param folder A copy of {@link save}. Put it back as it was. */
  restore(folder: string): void {
    for (const path of CODE) {
      rmSync(join(this.root, path), { recursive: true, force: true });
      copy(join(folder, path), join(this.root, path));
    }
  }

  /**
   * After the code of the store moved to another commit, put back what was installed on this server
   * and is not in the commit, or is older there.
   *
   * @param folder A copy of {@link save}, made before.
   * @throws {CommandError} If npm refuses them together.
   */
  async bringBack(folder: string): Promise<void> {
    const [before, now] = [this.#read(folder), this.#read(this.root)];
    const newer = Object.entries(before).filter(
      ([name, { version }]) => !now[name] || isNewer(version, now[name].version),
    );
    for (const [name, installed] of newer) {
      const path = folderOf(name);
      if (!existsSync(join(folder, path))) continue;
      rmSync(join(this.root, path), { recursive: true, force: true });
      copy(join(folder, path), join(this.root, path));
      now[name] = installed;
      this.log(`Keeping ${name} ${installed.version}, installed on this server`);
    }
    if (newer.length === 0) return;
    this.#write(now);
    await this.#lock();
  }

  /** Download the last version, put it in place of the one before, and take note of it. */
  async #install(name: string): Promise<void> {
    const folder = folderOf(name);
    const target = join(this.root, folder);
    const parent = join(this.root, ".store");
    mkdirSync(parent, { recursive: true });
    const work = mkdtempSync(join(parent, "package-"));
    try {
      const fresh = await this.#download(name, work);
      const { version } = manifestOf(fresh);
      if (this.#read(this.root)[name]?.version === version && existsSync(target)) {
        this.log(`${name} ${version} is the last version`);
        return;
      }
      const old = join(work, "old");
      if (existsSync(target)) renameSync(target, old);
      mkdirSync(join(target, ".."), { recursive: true });
      renameSync(fresh, target);
      try {
        await this.#lock();
      } catch (error) {
        rmSync(target, { recursive: true });
        if (existsSync(old)) renameSync(old, target);
        throw new CommandError(
          `${name} ${version} does not go with this version of the store: nothing was changed.`,
          { cause: error },
        );
      }
      const installed = { version: version!, integrity: integrityOf(target) };
      this.#write({ ...this.#read(this.root), [name]: installed });
      this.log(`${name} ${version} is in ${folder}`);
    } finally {
      rmSync(work, { recursive: true, force: true });
    }
  }

  /** @param name A package. @param work A folder for this only. @returns Where its files are. */
  async #download(name: string, work: string): Promise<string> {
    const pack = ["npm", "pack", `${name}@latest`, "--silent", "--pack-destination", work] as const;
    // npm checks the archive against the hash of the registry.
    await this.runner.run(pack, { capture: true });
    const archive = readdirSync(work).find((file) => file.endsWith(".tgz"));
    if (!archive) throw new CommandError(`npm did not give ${name}.`);
    if (this.keys) await this.#checkSignature(name, join(work, archive), await this.keys());
    const fresh = join(work, "new");
    mkdirSync(fresh);
    await this.runner.run(
      ["tar", "-xzf", join(work, archive), "-C", fresh, "--strip-components=1"],
      { capture: true },
    );
    const entries = readdirSync(fresh, { recursive: true, withFileTypes: true });
    if (entries.some((entry) => !entry.isFile() && !entry.isDirectory())) {
      throw new CommandError(`${name} holds something else than files.`);
    }
    const manifest = manifestOf(fresh);
    if (manifest.name !== name) throw new CommandError(`The package ${name} has another name.`);
    for (const key of FOR_AUTHORS) delete manifest[key];
    writeFileSync(join(fresh, "package.json"), `${JSON.stringify(manifest, null, 2)}\n`);
    return fresh;
  }

  /** @throws {CommandError} If npm did not sign this archive as the last version of a package. */
  async #checkSignature(name: string, archive: string, keys: RegistryKey[]): Promise<void> {
    const view = ["npm", "view", `${name}@latest`, "version", "dist.signatures", "time", "--json"];
    const about = JSON.parse(
      await this.runner.run(view as [string, ...string[]], { capture: true }),
    ) as {
      version: string;
      "dist.signatures"?: SignedPackage["signatures"];
      time: Record<string, string>;
    };
    const { version, time, "dist.signatures": signatures = [] } = about;
    checkSignature(
      { name, version, signatures, publishedAt: time[version] ?? "" },
      readFileSync(archive),
      keys,
    );
  }

  /** Give the packages of the store to npm, which refuses those that do not go together. */
  async #lock(): Promise<void> {
    const options = ["--package-lock-only", "--ignore-scripts", "--no-audit", "--no-fund"];
    await this.runner.run(["npm", "install", ...options], { capture: true });
  }

  #read(folder: string): InstalledList {
    const file = join(folder, LIST);
    if (!existsSync(file)) return {};
    return (JSON.parse(readFileSync(file, "utf8")) as { packages: InstalledList }).packages;
  }

  #write(list: InstalledList): void {
    const packages = Object.fromEntries(
      Object.entries(list).sort(([a], [b]) => a.localeCompare(b)),
    );
    writeFileSync(join(this.root, LIST), `${JSON.stringify({ packages }, null, 2)}\n`);
  }
}

type Manifest = { name?: string; version?: string } & Partial<Record<string, unknown>>;

/** @param folder A package. @returns What its `package.json` says; nothing when it has none. */
function manifestOf(folder: string): Manifest {
  const file = join(folder, "package.json");
  return existsSync(file) ? (JSON.parse(readFileSync(file, "utf8")) as Manifest) : {};
}

/** @param text A name. @returns It with its scope. @throws {CommandError} If it is not one. */
function fullName(text: string): string {
  const [, kind, name] = NAME.exec(text) ?? [];
  if (!kind) {
    throw new CommandError("Name a theme or a module, such as theme-linen or module-email-smtp.");
  }
  return `@modulerjs/${kind}-${name}`;
}

/** @param name A package. @returns Its folder in a store. */
function folderOf(name: string): string {
  const [, kind, short] = NAME.exec(name)!;
  return `${kind}s/${short}`;
}

/** @param parent A folder. @returns The names of the folders in it that are packages. */
function foldersOf(parent: string): string[] {
  if (!existsSync(parent)) return [];
  return readdirSync(parent, { withFileTypes: true }).flatMap((entry) =>
    existsSync(join(parent, entry.name, "package.json")) ? [entry.name] : [],
  );
}

/** @param from A file or a folder, which may not exist. @param to Where its copy goes. */
function copy(from: string, to: string): void {
  if (!existsSync(from)) return;
  // The packages that npm put there are not a part of it.
  cpSync(from, to, { recursive: true, filter: (path) => !path.endsWith("node_modules") });
}

/**
 * Compute what tells a folder from one that was changed.
 *
 * @param folder The folder of a theme or a module.
 * @returns The hash of its files. Git may write their line ends in another way on Windows.
 */
export function integrityOf(folder: string): string {
  const files = readdirSync(folder, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => relative(folder, join(entry.parentPath, entry.name)).split(sep).join("/"))
    .filter((path) => !path.split("/").includes("node_modules"))
    .sort();
  const hash = createHash("sha256");
  for (const path of files) {
    const content = readFileSync(join(folder, path)).toString("latin1").replaceAll("\r\n", "\n");
    hash.update(`${path}\0${content.length}\0${content}`, "latin1");
  }
  return `sha256-${hash.digest("base64")}`;
}

/** @param version A version. @param other Another one. @returns Whether the first one is newer. */
function isNewer(version: string, other: string): boolean {
  const [a, b] = [version, other].map((text) => text.split(/[.+-]/).slice(0, 3).map(Number));
  const index = a!.findIndex((part, at) => part !== b![at]);
  return index >= 0 && a![index]! > b![index]!;
}
