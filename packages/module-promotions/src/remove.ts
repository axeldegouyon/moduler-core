import { defineScript } from "@moduler/sdk";

/** Deletes the promotions, their codes and the settings of the module. */
export default defineScript(({ data }) => data.remove());
