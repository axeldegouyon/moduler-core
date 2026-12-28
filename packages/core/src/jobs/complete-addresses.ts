import type { MedusaContainer } from "@medusajs/framework/types";
import { getRuntime } from "../runtime";

/** Give an address to what lacks one in the whole catalog, every night, in case an event was lost. */
export default async function run(container: MedusaContainer): Promise<void> {
  const { addresses } = await getRuntime(container);
  await addresses.complete("PRODUCT");
  await addresses.complete("CATEGORY");
}

export const config = { name: "moduler-complete-addresses", schedule: "40 3 * * *" };
