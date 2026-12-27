import { defineScript } from "@modulerjs/config";

/** Deletes the account of the module, its keys and the events that were for it. */
export default defineScript(({ data }) => data.remove());
