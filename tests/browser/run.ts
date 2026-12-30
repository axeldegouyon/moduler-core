import { spawn, type SpawnOptions } from "node:child_process";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { readFileSync } from "node:fs";

/** Raised when a command of the store fails; the message ends with what it wrote. */
export class CommandFailed extends Error {}

const LAST_LINES = 30;

/**
 * Find the file of a command in the packages of a folder.
 *
 * @param from Where the package is looked for: the store, or this package.
 * @param name The package.
 * @param command The command, when it does not have the name of the package.
 * @returns The path of the JavaScript file.
 */
export function commandOf(from: string, name: string, command = name): string {
  // Some packages do not export their `package.json`: their folder is found by hand.
  const paths = createRequire(join(from, "package.json")).resolve.paths(name) ?? [];
  for (const path of paths) {
    const file = join(path, name, "package.json");
    try {
      const { bin } = JSON.parse(readFileSync(file, "utf8")) as { bin: Record<string, string> };
      return join(dirname(file), typeof bin === "string" ? bin : bin[command]!);
    } catch {
      // Not in this folder.
    }
  }
  throw new Error(`${name} is not installed: run npm install first`);
}

/**
 * Run a Node command to its end.
 *
 * @param args The file and its arguments.
 * @param options Where it runs and its environment. With `stdio: "inherit"`, it is shown.
 * @throws {CommandFailed} If it fails.
 */
export function run(args: readonly string[], options: SpawnOptions): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, args, { stdio: "pipe", ...options });
    const lines: string[] = [];
    const keep = (data: Buffer) => lines.push(data.toString());
    child.stdout?.on("data", keep);
    child.stderr?.on("data", keep);
    child.once("error", reject);
    child.once("close", (code) => {
      if (code === 0) return resolve();
      const end = lines.join("").trimEnd().split("\n").slice(-LAST_LINES).join("\n");
      reject(new CommandFailed(`${args.join(" ")} failed (${code})\n${end}`));
    });
  });
}
