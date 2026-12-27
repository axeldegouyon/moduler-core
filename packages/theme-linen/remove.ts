import { defineScript } from "@modulerjs/config";

/** Deletes the texts and the pictures of the shop that only this theme shows. */
export default defineScript(({ data }) => data.remove());
