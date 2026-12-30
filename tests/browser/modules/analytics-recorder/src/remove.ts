import { defineScript } from "@moduler/contracts";

/** Deletes the account of the module, its keys and the events that were for it. */
export default defineScript(({ data }) => data.remove());
