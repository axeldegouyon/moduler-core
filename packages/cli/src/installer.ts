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
import semver from "semver";
import { CommandError } from "./env-file.js";
import { isOfficial } from "./package-names.js";
import type { CatalogEntry, PackageAction } from "./packages.js";

/** Longest request that is read, in bytes. */
const MAX_REQUEST = 8192;
const MAX_NAMES = 50;
const MAX_LINES = 50;
const DAY_MS = 86_400_000;
/** How long after its time the night update can still start: later, customers are there. */
const NIGHT_MS = 2 * 3_600_000;
const ID = /^[\w-]{1,64}$/;
const ACTIONS: readonly unknown[] = ["install", "update", "remove"] satisfies PackageAction[];

/** Something that the admin asks for. */
export type InstallerRequest = { id: string } & (
  | { action: PackageAction; names: string[] }
  /** Look for new versions now. */
  | { action: "check" }
  /** Turn the automatic updates on or off. */
  | { action: "automatic"; isOn: boolean }
);

/** A change of the themes and the modules, and what became of it. */
export interface InstallJob {
  id: string;
  action: PackageAction;
  names: string[];
  /** Whether the service decided it, at night. */
  isAutomatic: boolean;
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
  /** The last time npm gave the versions; null before the first answer. */
  checkedAt: string | null;
  /** Whether new versions are installed every night. */
  isAutomatic: boolean;
  job: InstallJob | null;
  /** The official themes and modules, and those of the store. */
  packages: CatalogEntry[];
}

interface Dependencies {
  /** Asks npm for the themes and the modules. */
  search: () => Promise<CatalogEntry[]>;
  /** Looks at the folders of the store again, without npm. */
  catalog: (known: readonly CatalogEntry[]) => CatalogEntry[];
  /** Changes the store. */
  change: (
    job: Pick<InstallJob, "action" | "names" | "isAutomatic">,
    log: (line: string) => void,
  ) => Promise<void>;
  /** @returns When the night check runs, such as `03:30`, in UTC. */
  nightAt: () => string;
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
 * Installs, updates and removes the official themes and modules that an owner chose in the admin,
 * and looks for new versions every night. It runs on the server, next to the store: the admin
 * leaves a request in a folder, and never controls Docker nor the server.
 */
export class Installer {
  readonly #folders: { requests: string; state: string };
  readonly #now: () => Date;
  readonly #state: InstallerState;
  /** When this run of the service asked npm. An update of the store starts another run, for which
   * the answer may be different. */
  #askedAt = 0;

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

  /** Do the next thing that the admin asked for, or what there is to do every night. */
  async work(): Promise<void> {
    const request = this.#next();
    if (!request) return this.#workAtNight();
    if (request.action === "check") return this.#check();
    if (request.action === "automatic") {
      this.#state.isAutomatic = request.isOn;
      return this.beat();
    }
    const { id, action, names } = request;
    await this.#change({ id, action, names, isAutomatic: false });
  }

  /** Look for new versions once a night, and install them when the owner wants that. */
  async #workAtNight(): Promise<void> {
    const now = this.#now().getTime();
    const night = lastTime(this.deps.nightAt(), now);
    const { checkedAt, isAutomatic } = this.#state;
    const isDue = Math.max(this.#askedAt, Date.parse(checkedAt ?? "") || 0) < night;
    if (!isDue && this.#askedAt > 0) return;
    await this.#check();
    if (!isDue || !isAutomatic || now - night > NIGHT_MS) return;
    const names = this.#state.packages.filter(isSafeUpdate).map(({ name }) => name);
    if (names.length === 0) return;
    await this.#change({ id: `night-${now}`, action: "update", names, isAutomatic: true });
  }

  /** @param about What to change. Change it, and keep what happened for the admin. */
  async #change(about: Pick<InstallJob, "id" | "action" | "names" | "isAutomatic">): Promise<void> {
    const startedAt = this.#now().toISOString();
    const job: InstallJob = {
      ...about,
      ...{ status: "running", startedAt, finishedAt: null, lines: [] },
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
      await this.deps.change(job, log);
      isDone = true;
    } catch (error) {
      log(error instanceof CommandError ? error.message : "Something unexpected happened.");
      if (!(error instanceof CommandError)) console.error(error);
    }
    this.#state.packages = this.deps.catalog(this.#state.packages);
    this.#finish(job, isDone ? "done" : "failed");
  }

  /** @param job A job. @param status How it ended. */
  #finish(job: InstallJob, status: "done" | "failed"): void {
    job.status = status;
    job.finishedAt = this.#now().toISOString();
    this.beat();
  }

  /** Ask npm for the last versions. Without an answer, the list of before stays. */
  async #check(): Promise<void> {
    // Also without an answer: the next question is for the next night, or for the admin.
    this.#askedAt = this.#now().getTime();
    try {
      this.#state.packages = await this.deps.search();
      this.#state.checkedAt = this.#now().toISOString();
    } catch (error) {
      console.error(`The list of modules was not read: ${(error as Error).message}`);
      this.#state.packages = this.deps.catalog(this.#state.packages);
    }
    this.beat();
  }

  /** @returns What the last run of the service left. */
  #readState(): InstallerState {
    const empty = { seenAt: "", checkedAt: null, isAutomatic: false, job: null, packages: [] };
    try {
      const file = join(this.#folders.state, "state.json");
      return { ...empty, ...(JSON.parse(readFileSync(file, "utf8")) as InstallerState) };
    } catch {
      return empty;
    }
  }

  /** @returns The oldest request that makes sense. It is deleted first, so that it runs once. */
  #next(): InstallerRequest | null {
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

/** @param time A time of the day in UTC. @param now Now. @returns The last moment it was. */
function lastTime(time: string, now: number): number {
  const [hours, minutes] = time.split(":").map(Number) as [number, number];
  const today = new Date(now).setUTCHours(hours, minutes, 0, 0);
  return today <= now ? today : today - DAY_MS;
}

/** @returns Whether a package has a new version that changes nothing for the store. */
const isSafeUpdate = ({ state, version, latest }: CatalogEntry): boolean =>
  state === "installed" &&
  Boolean(version && latest) &&
  semver.gt(latest!, version!) &&
  // A major version waits for the owner.
  semver.satisfies(latest!, `^${version}`);

/**
 * Read a request. The store writes it, and somebody who broke into the store could write
 * anything: only official names and known actions pass, and a link to another file does not.
 *
 * @param file The file.
 * @returns The request, or null when it is not one.
 */
function readRequest(file: string): InstallerRequest | null {
  let handle: number | undefined;
  try {
    handle = openSync(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    const about = fstatSync(handle);
    if (!about.isFile() || about.size > MAX_REQUEST) return null;
    const request = JSON.parse(readFileSync(handle, "utf8")) as Record<string, unknown>;
    const { id, action, names, isOn } = request;
    if (typeof id !== "string" || !ID.test(id)) return null;
    if (action === "check") return { id, action };
    if (action === "automatic") return typeof isOn === "boolean" ? { id, action, isOn } : null;
    if (!ACTIONS.includes(action) || !Array.isArray(names)) return null;
    if (names.length === 0 || names.length > MAX_NAMES) return null;
    if (!names.every((name) => typeof name === "string" && isOfficial(name))) return null;
    return { id, action: action as PackageAction, names: names as string[] };
  } catch {
    return null;
  } finally {
    if (handle !== undefined) closeSync(handle);
  }
}
