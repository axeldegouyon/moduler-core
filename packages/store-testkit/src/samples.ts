import { join } from "node:path";
import { commandOf, run } from "./run.js";

/** What Medusa runs, inside the backend of the store. */
export const SAMPLES_SCRIPT = join(import.meta.dirname, "backend", "add-samples.js");
/** Opens the store of the tests, once Medusa runs it. */
export const OPENING_SCRIPT = join(import.meta.dirname, "backend", "open-store.js");

/**
 * Add the sample products to the store of the developer. A store that sells something is refused.
 *
 * @param root The root of the store.
 * @throws If the store has products, or its database does not answer.
 */
export async function loadSamples(root: string): Promise<void> {
  await run([commandOf(root, "@medusajs/cli", "medusa"), "exec", SAMPLES_SCRIPT], {
    cwd: join(root, "apps/core"),
    stdio: "inherit",
  });
}
