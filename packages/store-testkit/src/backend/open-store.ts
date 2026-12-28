import { createRequire } from "node:module";
import { join } from "node:path";
import type { ExecArgs } from "@medusajs/framework/types";
import type * as Setup from "@moduler/core/services/store/setup";

/**
 * Open the store of the tests with four languages, and the sandboxes of `local/modules/` in place of
 * outside services. The store then prepares its database as usual, and leaves these answers.
 *
 * @param args Medusa's container.
 * @throws If the store lacks a sandbox.
 */
export default async function openStore({ container }: ExecArgs): Promise<void> {
  // The core of the store, and not another copy: it holds the services that Medusa started.
  const load = createRequire(join(process.cwd(), "package.json"));
  const { setupStore } = load("@moduler/core/services/store/setup") as typeof Setup;
  await setupStore(container, {
    setup: { locales: ["en", "fr", "es", "de"] },
    modules: [
      { family: "payment", name: "system" },
      { family: "payment", name: "sandbox" },
      { family: "analytics", name: "sandbox" },
      { family: "supplier", name: "sandbox" },
    ],
  });
}
