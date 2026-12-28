import type { MedusaContainer } from "@medusajs/framework/types";
import { getRuntime } from "../runtime";

/** End the subscriptions to the products that the store no longer sells, every night. */
export default async function run(container: MedusaContainer): Promise<void> {
  await (await getRuntime(container)).subscriptions.endWithdrawn();
}

export const config = { name: "moduler-end-withdrawn-subscriptions", schedule: "20 4 * * *" };
