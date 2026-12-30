import { defineScript } from "@moduler/sdk";

/**
 * Deletes the subscriptions and the settings of the module. Nobody is charged any more; the orders
 * of the deliveries stay.
 */
export default defineScript(({ data }) => data.remove());
