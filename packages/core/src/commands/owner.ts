import { createInterface } from "node:readline/promises";
import { Writable } from "node:stream";
import type { Core } from "../core.js";
import { StoreError } from "../platform/errors.js";

const LATER = "The store has no owner yet, so nobody can open the admin: run the setup again.";

/**
 * Ask in the terminal who opens the admin, when the store has nobody.
 *
 * @param core The store.
 * @param say Shows a line.
 */
export async function askForOwner(core: Core, say: (line: string) => void): Promise<void> {
  const { operators } = core.features;
  if (await operators.hasOwner()) return;
  // Without a terminal, a question would wait for ever.
  if (!process.stdin.isTTY) return say(LATER);
  say("\nThe store has no owner yet. Who opens the admin?");
  for (;;) {
    const email = await ask("Email: ");
    const password = email === null ? null : await ask("Password: ", true);
    if (email === null || password === null) return say(`\n${LATER}`);
    try {
      await operators.createOwner({ email, password });
      return say(`${email} can open the admin`);
    } catch (error) {
      if (!(error instanceof StoreError)) throw error;
      say(error.message);
    }
  }
}

/**
 * Read a line of the terminal.
 *
 * @param question What is shown before it.
 * @param isSecret Hides what is typed.
 * @returns The line; null when the person leaves with Ctrl+C or Ctrl+D.
 */
async function ask(question: string, isSecret = false): Promise<string | null> {
  const output = new Writable({
    write(chunk, _encoding, done) {
      if (!isSecret) process.stdout.write(chunk as Buffer);
      done();
    },
  });
  if (isSecret) process.stdout.write(question);
  const reader = createInterface({ input: process.stdin, output, terminal: true });
  try {
    return await new Promise<string | null>((resolve, reject) => {
      reader.once("SIGINT", () => resolve(null));
      reader.once("close", () => resolve(null));
      reader.question(isSecret ? "" : question).then((line) => resolve(line.trim()), reject);
    });
  } finally {
    reader.close();
    if (isSecret) process.stdout.write("\n");
  }
}
