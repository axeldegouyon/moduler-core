import { randomUUID } from "node:crypto";
import { readdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { MedusaError } from "@medusajs/framework/utils";
import { z } from "@medusajs/framework/zod";
import type { OperatorAlerts } from "../alerts/operator-alerts";

/** During a change, the server says every ten seconds that it is there: after this long, it is not. */
const SILENCE_MS = 60_000;
const HOUR_MS = 3_600_000;
/** How every archive starts. */
const ZIP = Buffer.from("PK\u0003\u0004");

const actionSchema = z.enum(["install", "update", "remove"]);

/** The largest archive that the server reads. */
export const MAX_ARCHIVE_BYTES = 10_000_000;

const stateSchema = z.object({
  seenAt: z.string(),
  /** The last time npm gave the versions. */
  checkedAt: z.string().nullable(),
  /** Whether new versions are installed every night. */
  isAutomatic: z.boolean(),
  job: z
    .object({
      names: z.array(z.string()),
      isAutomatic: z.boolean(),
      status: z.enum(["running", "done", "failed"]),
      startedAt: z.string(),
      finishedAt: z.string().nullable(),
      lines: z.array(z.string()),
    })
    .nullable(),
  packages: z.array(
    z.object({
      name: z.string(),
      folder: z.string(),
      description: z.string(),
      version: z.string().nullable(),
      /** The last version that goes with this store. */
      latest: z.string().nullable(),
      /** A later one, which waits for an update of the store. */
      next: z.string().nullable(),
      /** `archive`: it came from a file, and `own`: only the store changes it. */
      state: z.enum(["installed", "archive", "own", "available"]),
    }),
  ),
});
type State = z.infer<typeof stateSchema>;

/** A theme or a module to change. */
const taskSchema = z.union([
  z.strictObject({
    action: actionSchema,
    name: z.string().max(200),
    /** For a removal: whether the data goes too, such as accounts, keys, texts and variables. */
    withData: z.boolean().optional(),
  }),
  /** An archive that {@link PackagesDesk.keepArchive} kept. */
  z.strictObject({ action: z.literal("install"), archive: z.uuid() }),
]);

/** What an owner asks for. The changes that come together are one build. */
export const packagesRequestSchema = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("change"), tasks: z.array(taskSchema).min(1).max(50) }),
  z.strictObject({ action: z.literal("check") }),
  z.strictObject({ action: z.literal("automatic"), isOn: z.boolean() }),
]);
export type PackagesRequest = z.infer<typeof packagesRequestSchema>;

/** A theme or a module that the store has or could have. */
export type StorePackage = State["packages"][number] & {
  /** Whether the store works with it now: it cannot be removed. */
  isUsed: boolean;
  /** Whether {@link PackagesDesk.ask} accepts to update it. */
  canUpdate: boolean;
};

/** What the admin shows of the themes and the modules, and of the server that installs them. */
interface PackagesView extends Pick<State, "job" | "checkedAt" | "isAutomatic"> {
  /** Whether the server takes requests: `moduler apply` ran there. */
  isAvailable: boolean;
  /** Whether a request waits for it. */
  isWaiting: boolean;
  packages: StorePackage[];
}

interface Dependencies {
  /** Where the shared folders are; undefined when the server gave none. */
  folder: string | undefined;
  /** The folders of the modules that are turned on, and of the theme in use. */
  used: readonly string[];
  alerts: Pick<OperatorAlerts, "raise">;
  now?: () => Date;
}

const NOTHING: PackagesView = {
  isAvailable: false,
  isWaiting: false,
  checkedAt: null,
  isAutomatic: false,
  job: null,
  packages: [],
};

/**
 * Asks the server to change the themes and the modules. The two only share folders: the store
 * writes a request in one, which makes systemd start `moduler apply`, and can only read the other.
 * So it controls neither the server nor Docker, even when somebody breaks into it.
 */
export class PackagesDesk {
  readonly #now: () => Date;

  /** @param deps The shared folders, and what the store works with. */
  constructor(private readonly deps: Dependencies) {
    this.#now = deps.now ?? (() => new Date());
  }

  /** @returns What the server last said, and whether it takes requests. */
  async view(): Promise<PackagesView> {
    const state = await this.#read();
    if (!state) return NOTHING;
    const { seenAt, checkedAt, isAutomatic, job, packages } = state;
    const isSilent = this.#now().getTime() - Date.parse(seenAt) > SILENCE_MS;
    const isLost = isSilent && job?.status === "running";
    return {
      isAvailable: true,
      isWaiting: await this.#isWaiting(),
      ...{ checkedAt, isAutomatic, job: isLost ? { ...job, status: "failed" } : job },
      packages: packages.map((one) => ({
        ...one,
        isUsed: this.deps.used.includes(one.folder),
        canUpdate: one.state === "installed" && one.latest !== null && one.latest !== one.version,
      })),
    };
  }

  /**
   * Leave a request to the server.
   *
   * @param request What to do.
   * @throws {MedusaError} If the server takes no request or is busy, or the store cannot change
   *   like this.
   */
  async ask(request: PackagesRequest): Promise<void> {
    const { packages } = await this.#ready();
    for (const task of request.action === "change" ? request.tasks : []) {
      if ("archive" in task) continue;
      const found = packages.find((one) => one.name === task.name);
      const problem = problemOf(task.action, found);
      if (problem) {
        throw new MedusaError(MedusaError.Types.NOT_ALLOWED, `${task.name}: ${problem}`);
      }
    }
    const file = join(this.deps.folder!, "requests", `${this.#now().getTime()}-${randomUUID()}`);
    await writeFile(file, JSON.stringify({ id: randomUUID(), ...request }), { mode: 0o644 });
    // The server only looks at names in ".json", so it never reads half of a request.
    await rename(file, `${file}.json`);
  }

  /**
   * Keep an archive for the request that names it. The server checks what it holds, and deletes
   * those that no request names.
   *
   * @param content The archive of a theme or a module.
   * @returns Its id.
   * @throws {MedusaError} If it is not one or is too large, or if the server takes no request or
   *   is busy.
   */
  async keepArchive(content: Buffer): Promise<string> {
    if (content.length > MAX_ARCHIVE_BYTES || !content.subarray(0, 4).equals(ZIP)) {
      const message = `Give a .zip archive of ${MAX_ARCHIVE_BYTES / 1_000_000} MB at most`;
      throw new MedusaError(MedusaError.Types.INVALID_DATA, message);
    }
    await this.#ready();
    const id = randomUUID();
    await writeFile(join(this.deps.folder!, "requests", `${id}.zip`), content, { mode: 0o644 });
    return id;
  }

  /** @returns What the server last said. @throws {MedusaError} If it takes no request or is busy. */
  async #ready(): Promise<PackagesView> {
    const view = await this.view();
    if (!view.isAvailable) {
      const message = "The server does not take changes from the admin";
      throw new MedusaError(MedusaError.Types.NOT_ALLOWED, message);
    }
    if (view.isWaiting || view.job?.status === "running") {
      throw new MedusaError(MedusaError.Types.CONFLICT, "Another change is not finished yet");
    }
    return view;
  }

  /**
   * Tell the operators that an update of the night failed: nobody was there to see it. The job that
   * asks runs every hour, so an older failure already had its alert.
   */
  async alertFailure(): Promise<void> {
    const job = (await this.#read())?.job;
    if (!job?.isAutomatic || job.status !== "failed") return;
    const age = this.#now().getTime() - Date.parse(job.finishedAt ?? job.startedAt);
    if (age > HOUR_MS) return;
    await this.deps.alerts.raise("moduleUpdateFailed", {
      names: job.names.join(", "),
      reason: job.lines.at(-1) ?? "",
    });
  }

  /** @returns What the server last wrote; null when `moduler apply` never ran there. */
  async #read(): Promise<State | null> {
    if (!this.deps.folder) return null;
    try {
      const text = await readFile(join(this.deps.folder, "state", "state.json"), "utf8");
      return stateSchema.parse(JSON.parse(text));
    } catch {
      return null;
    }
  }

  /** @returns Whether a request is still there. */
  async #isWaiting(): Promise<boolean> {
    const names = await readdir(join(this.deps.folder!, "requests")).catch(() => []);
    return names.some((name) => name.endsWith(".json"));
  }
}

/** @param action What an owner wants. @param found The package. @returns Why it cannot be done. */
function problemOf(
  action: z.infer<typeof actionSchema>,
  found: StorePackage | undefined,
): string | undefined {
  if (!found) return "there is no such theme or module";
  if (action === "install") {
    const isPossible = found.state === "available" && found.latest !== null;
    return isPossible ? undefined : "there is nothing to install";
  }
  if (action === "update") return found.canUpdate ? undefined : "there is nothing to update";
  if (!["installed", "archive"].includes(found.state)) return "there is nothing to remove";
  return found.isUsed ? "the store works with it: turn it off first" : undefined;
}
