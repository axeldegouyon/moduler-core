import {
  chmodSync,
  closeSync,
  constants,
  fstatSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { CommandError } from "./env-file.js";
import { type CatalogEntry, isOfficial } from "./packages.js";

/** Longest request that is read, in bytes. */
const MAX_REQUEST = 4096;
const MAX_LINES = 50;
const CATALOG_EVERY_MS = 3_600_000;
const ID = /^[\w-]{1,64}$/;

/** What the admin asks for. */
export type InstallAction = "install" | "update";

/** Something that the admin asked for, and what became of it. */
export interface InstallJob {
  id: string;
  action: InstallAction;
  name: string;
  status: "running" | "done" | "failed";
  startedAt: string;
  finishedAt: string | null;
  /** What happened, the last line last. */
  lines: string[];
}

/** What the admin reads. */
export interface InstallerState {
  /** The last time the service was there. */
  seenAt: string;
  job: InstallJob | null;
  /** The official themes and modules, and those of the store. */
  packages: CatalogEntry[];
}

interface Dependencies {
  /** Lists the themes and the modules; it may ask npm. */
  catalog: () => Promise<CatalogEntry[]>;
  /** Changes the store. */
  install: (action: InstallAction, name: string, log: (line: string) => void) => Promise<void>;
  now?: () => Date;
}

/**
 * Prepare the two folders that the store and this service share. The store writes in the first
 * one, and only reads the other.
 *
 * @param root The folder of the store.
 * @returns The folders.
 */
export function installerFolders(root: string): { requests: string; state: string } {
  const parent = join(root, ".store");
  // Nobody else on this server goes through it, so that the folder of requests can be open.
  mkdirSync(parent, { recursive: true, mode: 0o700 });
  chmodSync(parent, 0o700);
  const [requests, state] = ["requests", "state"].map((name) => join(parent, "installer", name));
  mkdirSync(requests!, { recursive: true });
  mkdirSync(state!, { recursive: true });
  // The user of the container is not the one of the server.
  chmodSync(requests!, 0o777);
  return { requests: requests!, state: state! };
}

/**
 * Installs the official themes and modules that an owner chose in the admin. It runs on the
 * server, next to the store: the admin leaves a request in a folder, and never controls Docker
 * nor the server.
 */
export class Installer {
  readonly #folders: { requests: string; state: string };
  readonly #now: () => Date;
  #state: InstallerState;
  #catalogAt = 0;

  /** @param root The folder of the store. @param deps What it runs. */
  constructor(
    root: string,
    private readonly deps: Dependencies,
  ) {
    this.#folders = installerFolders(root);
    this.#now = deps.now ?? (() => new Date());
    this.#state = this.#readState();
    const { job } = this.#state;
    if (job?.status === "running") {
      job.lines.push("The service was stopped before the end. Run “npm run deploy” on the server.");
      this.#finish(job, "failed");
    }
  }

  /** Say that the service is there. */
  beat(): void {
    this.#state.seenAt = this.#now().toISOString();
    const file = join(this.#folders.state, "state.json");
    writeFileSync(`${file}.new`, JSON.stringify(this.#state));
    // Replaced at once, so that the store never reads half of it.
    renameSync(`${file}.new`, file);
  }

  /**
   * Do the next thing that the admin asked for, if any, and look for new versions every hour.
   *
   * @returns Whether it changed the store.
   */
  async work(): Promise<boolean> {
    const request = this.#next();
    if (!request) {
      if (this.#now().getTime() - this.#catalogAt >= CATALOG_EVERY_MS) await this.#refresh();
      return false;
    }
    const job: InstallJob = {
      ...request,
      status: "running",
      startedAt: this.#now().toISOString(),
      finishedAt: null,
      lines: [],
    };
    this.#state.job = job;
    this.beat();
    const log = (line: string) => {
      console.log(line);
      job.lines = [...job.lines, line].slice(-MAX_LINES);
      this.beat();
    };
    let isDone = false;
    try {
      await this.deps.install(job.action, job.name, log);
      isDone = true;
    } catch (error) {
      log(error instanceof CommandError ? error.message : "Something unexpected happened.");
      if (!(error instanceof CommandError)) console.error(error);
    }
    await this.#refresh();
    this.#finish(job, isDone ? "done" : "failed");
    return isDone;
  }

  /** @param job A job. @param status How it ended. */
  #finish(job: InstallJob, status: "done" | "failed"): void {
    job.status = status;
    job.finishedAt = this.#now().toISOString();
    this.beat();
  }

  /** Read the versions again. Without an answer of npm, the list of before stays. */
  async #refresh(): Promise<void> {
    this.#catalogAt = this.#now().getTime();
    try {
      this.#state.packages = await this.deps.catalog();
    } catch (error) {
      console.error(`The list of modules was not read: ${(error as Error).message}`);
    }
    this.beat();
  }

  /** @returns What the last run of the service left. */
  #readState(): InstallerState {
    const empty = { seenAt: "", job: null, packages: [] };
    try {
      const file = join(this.#folders.state, "state.json");
      return { ...empty, ...(JSON.parse(readFileSync(file, "utf8")) as InstallerState) };
    } catch {
      return empty;
    }
  }

  /** @returns The oldest request that makes sense. It is deleted first, so that it runs once. */
  #next(): Pick<InstallJob, "id" | "action" | "name"> | null {
    const { requests } = this.#folders;
    for (const name of readdirSync(requests).sort()) {
      // Being written.
      if (!name.endsWith(".json")) continue;
      const file = join(requests, name);
      const request = readRequest(file);
      try {
        rmSync(file, { force: true, recursive: true });
      } catch {
        // It would come back for ever.
        continue;
      }
      if (request) return request;
      console.error("A request that makes no sense was ignored.");
    }
    return null;
  }
}

/**
 * Read a request. The store writes it, and somebody who broke into the store could write
 * anything: only an official name and a known action pass, and a link to another file does not.
 *
 * @param file The file.
 * @returns The request, or null when it is not one.
 */
function readRequest(file: string): Pick<InstallJob, "id" | "action" | "name"> | null {
  let handle: number | undefined;
  try {
    handle = openSync(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    const about = fstatSync(handle);
    if (!about.isFile() || about.size > MAX_REQUEST) return null;
    const { id, action, name } = JSON.parse(readFileSync(handle, "utf8")) as Record<
      string,
      unknown
    >;
    if (typeof id !== "string" || !ID.test(id)) return null;
    if (typeof name !== "string" || !isOfficial(name)) return null;
    if (action !== "install" && action !== "update") return null;
    return { id, action, name };
  } catch {
    return null;
  } finally {
    if (handle !== undefined) closeSync(handle);
  }
}
