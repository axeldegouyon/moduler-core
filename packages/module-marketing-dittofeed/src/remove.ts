import { defineScript } from "@modulerjs/config";

/** Deletes the account of the module, with its keys. */
export default defineScript(({ data }) => data.remove());
