import { randomUUID } from "node:crypto";
import { readdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { MedusaError } from "@medusajs/framework/utils";
import { z } from "@medusajs/framework/zod";
import type { OperatorAlerts } from "../alerts/operator-alerts";

/** The service writes its state every ten seconds: after this long, it is not there. */
const SILENCE_MS = 60_000;
const HOUR_MS = 3_600_000;
/** How every archive starts. */
const ZIP = Buffer.from("PK\u0003\u0004");

const actionSchema = z.enum(["install", "update", "remove"]);

/** The largest archive that the installer of the server reads. */
export const MAX_ARCHIVE_BYTES = 10_000_000;

const stateSchema = z.object({
  seenAt: z.string(),
  /** The last time npm gave the versions. */
  checkedAt: z.string().nullable(),
  /** Whether new versions are installed every night. */
  isAutomatic: z.boolean(),
  job: z
    .object({
      action: actionSchema,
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

/** What an owner asks for. */
export const installerRequestSchema = z.discriminatedUnion("action", [
  z.strictObject({
    action: actionSchema,
    names: z.array(z.string().max(200)).min(1).max(50),
    /** For a removal: whether the data goes too, such as accounts, keys, texts and variables. */
    withData: z.boolean().optional(),
  }),
  z.strictObject({ action: z.literal("check") }),
  z.strictObject({ action: z.literal("automatic"), isOn: z.boolean() }),
]);
export type InstallerRequest = z.infer<typeof installerRequestSchema>;

/** A theme or a module that the store has or could have. */
export type StorePackage = State["packages"][number] & {
  /** Whether the store works with it now: it cannot be removed. */
  isUsed: boolean;
  /** Whether {@link Installer.ask} accepts to update it. */
  canUpdate: boolean;
};

/** What the admin shows of the themes and the modules, and of the service that installs them. */
interface InstallerView extends Pick<State, "job" | "checkedAt" | "isAutomatic"> {
  /** Whether the service runs on the server. */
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

const NOTHING: InstallerView = {
  isAvailable: false,
  isWaiting: false,
  checkedAt: null,
  isAutomatic: false,
  job: null,
  packages: [],
};

/**
 * Asks the service of the server, `moduler installer`, to change the themes and the modules. The
 * two only share folders: the store writes a request in one, and can only read the other. So it
 * controls neither the server nor Docker, even when somebody breaks into it.
 */
export class Installer {
  readonly #now: () => Date;

  /** @param deps The shared folders, and what the store works with. */
  constructor(private readonly deps: Dependencies) {
    this.#now = deps.now ?? (() => new Date());
  }

  /** @returns What the service last said, and whether it is there. */
  async view(): Promise<InstallerView> {
    const state = await this.#read();
    if (!state) return NOTHING;
    const { seenAt, checkedAt, isAutomatic, job, packages } = state;
    return {
      isAvailable: this.#now().getTime() - Date.parse(seenAt) < SILENCE_MS,
      isWaiting: await this.#isWaiting(),
      ...{ checkedAt, isAutomatic, job },
      packages: packages.map((one) => ({
        ...one,
        isUsed: this.deps.used.includes(one.folder),
        canUpdate: one.state === "installed" && one.latest !== null && one.latest !== one.version,
      })),
    };
  }

  /**
   * Leave a request to the service.
   *
   * @param request What to do.
   * @throws {MedusaError} If the service is away or busy, or the store cannot change like this.
   */
  async ask(request: InstallerRequest): Promise<void> {
    const { packages } = await this.#ready();
    if ("names" in request) {
      for (const name of request.names) {
        const problem = problemOf(
          request.action,
          packages.find((one) => one.name === name),
        );
        if (problem) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, `${name}: ${problem}`);
      }
    }
    await this.#send(randomUUID(), request);
  }

  /**
   * Give the service an archive to install, or to put in place of an older version. The service
   * checks what it holds.
   *
   * @param content The archive.
   * @throws {MedusaError} If it is not one or is too large, or if the service is away or busy.
   */
  async askArchive(content: Buffer): Promise<void> {
    if (content.length > MAX_ARCHIVE_BYTES || !content.subarray(0, 4).equals(ZIP)) {
      const message = `Give a .zip archive of ${MAX_ARCHIVE_BYTES / 1_000_000} MB at most`;
      throw new MedusaError(MedusaError.Types.INVALID_DATA, message);
    }
    await this.#ready();
    const id = randomUUID();
    // Before the request, which names it by its id.
    await writeFile(join(this.deps.folder!, "requests", `${id}.zip`), content, { mode: 0o644 });
    await this.#send(id, { action: "archive" });
  }

  /** @returns What the service last said. @throws {MedusaError} If it is away or busy. */
  async #ready(): Promise<InstallerView> {
    const view = await this.view();
    if (!this.deps.folder || !view.isAvailable) {
      throw new MedusaError(
        MedusaError.Types.NOT_ALLOWED,
        "The installer does not run on the server",
      );
    }
    if (view.isWaiting || view.job?.status === "running") {
      throw new MedusaError(MedusaError.Types.CONFLICT, "The installer is busy");
    }
    return view;
  }

  /** @param id Names the request. @param request What to do. */
  async #send(id: string, request: InstallerRequest | { action: "archive" }): Promise<void> {
    const file = join(this.deps.folder!, "requests", `${this.#now().getTime()}-${id}`);
    await writeFile(file, JSON.stringify({ id, ...request }), { mode: 0o644 });
    // The service only looks at names in ".json", so it never reads half of a request.
    await rename(file, `${file}.json`);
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

  /** @returns What the service last wrote; null when it never ran on this server. */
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
