import { defineScript } from "@moduler/sdk";

/**
 * Deletes the stock, the suppliers, the parcels, the returns and the settings of the module. The
 * products and the orders stay in the core, with where each order was.
 */
export default defineScript(({ data }) => data.remove());
