import type { MedusaContainer } from "@medusajs/framework/types";
import { getRuntime } from "../runtime";

/** Look every hour for an automatic update that failed, and alert on it once. */
export default async function run(container: MedusaContainer): Promise<void> {
  await (await getRuntime(container)).packagesDesk.alertFailure();
}

export const config = { name: "moduler-alert-failed-updates", schedule: "40 * * * *" };
