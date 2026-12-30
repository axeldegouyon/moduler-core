import { defineScript } from "@moduler/sdk";

/** Deletes the affiliates, their commissions, their payouts and the settings of the module. */
export default defineScript(({ data }) => data.remove());
