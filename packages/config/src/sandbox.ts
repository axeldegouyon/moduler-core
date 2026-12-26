import { appendFile, mkdir } from "node:fs/promises";
import { join } from "node:path";
import { z } from "./index.js";

/** The settings of a sandbox that keeps what it receives in files. */
export const sandboxSettings = z.strictObject({
  /** Where the files go, from the folder of the app. Git and the development server ignore it. */
  folder: z.string().min(1).default(".sandbox"),
});

/** Keeps what a sandbox receives, one line of JSON for each thing, for a developer to read. */
export class SandboxLog {
  /** @param folder Where. @param name The name of the file, without its extension. */
  constructor(
    private readonly folder: string,
    private readonly name: string,
  ) {}

  /** @param record What the sandbox received. */
  async write(record: object): Promise<void> {
    await mkdir(this.folder, { recursive: true });
    const line = JSON.stringify({ at: new Date(), ...record });
    await appendFile(join(this.folder, `${this.name}.jsonl`), `${line}\n`);
  }
}
