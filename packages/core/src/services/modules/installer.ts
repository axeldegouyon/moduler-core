import { randomUUID } from "node:crypto";
import { readdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { MedusaError } from "@medusajs/framework/utils";
import { z } from "zod";

/** The service writes its state every ten seconds: after this long, it is not there. */
const SILENCE_MS = 60_000;

const stateSchema = z.object({
  seenAt: z.string(),
  job: z
    .object({
      action: z.enum(["install", "update"]),
      name: z.string(),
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
      latest: z.string().nullable(),
      state: z.enum(["installed", "changed", "missing", "own", "available"]),
    }),
  ),
});
type State = z.infer<typeof stateSchema>;

/** What the admin shows of the themes and the modules, and of the service that installs them. */
export interface InstallerView extends Pick<State, "job" | "packages"> {
  /** Whether the service runs on the server. */
  isAvailable: boolean;
  /** Whether a request waits for it. */
  isWaiting: boolean;
}

/** What an owner asks for. */
export interface InstallRequest {
  action: "install" | "update";
  name: string;
}

/**
 * Asks the service of the server, `moduler installer`, to install a theme or a module. The two
 * only share folders: the store writes a request in one, and can only read the other. So it
 * controls neither the server nor Docker, even when somebody breaks into it.
 */
export class Installer {
  /**
   * @param folder Where the shared folders are; undefined when the server gave none.
   * @param now The clock.
   */
  constructor(
    private readonly folder: string | undefined,
    private readonly now: () => Date = () => new Date(),
  ) {}

  /** @returns What the service last said, and whether it is there. */
  async view(): Promise<InstallerView> {
    const nothing = { isAvailable: false, isWaiting: false, job: null, packages: [] };
    if (!this.folder) return nothing;
    try {
      const text = await readFile(join(this.folder, "state", "state.json"), "utf8");
      const { seenAt, job, packages } = stateSchema.parse(JSON.parse(text));
      const waiting = await readdir(join(this.folder, "requests"));
      return {
        isAvailable: this.now().getTime() - Date.parse(seenAt) < SILENCE_MS,
        isWaiting: waiting.some((name) => name.endsWith(".json")),
        job,
        packages,
      };
    } catch {
      // The service never ran on this server.
      return nothing;
    }
  }

  /**
   * Leave a request to the service.
   *
   * @param request What to install or update.
   * @throws {MedusaError} If the service is away or busy, or the store cannot have this.
   */
  async ask({ action, name }: InstallRequest): Promise<void> {
    const { isAvailable, isWaiting, job, packages } = await this.view();
    if (!this.folder || !isAvailable) {
      throw new MedusaError(
        MedusaError.Types.NOT_ALLOWED,
        "The installer does not run on the server",
      );
    }
    if (isWaiting || job?.status === "running") {
      throw new MedusaError(MedusaError.Types.CONFLICT, "Another installation is running");
    }
    const found = packages.find((one) => one.name === name);
    const isPossible =
      action === "install"
        ? found?.state === "available"
        : found?.state === "installed" && found.latest !== null && found.latest !== found.version;
    if (!isPossible) {
      throw new MedusaError(MedusaError.Types.NOT_ALLOWED, `There is nothing to ${action} here`);
    }
    const id = randomUUID();
    const file = join(this.folder, "requests", `${this.now().getTime()}-${id}`);
    await writeFile(file, JSON.stringify({ id, action, name }), { mode: 0o644 });
    // The service only looks at names in ".json", so it never reads half of a request.
    await rename(file, `${file}.json`);
  }
}
